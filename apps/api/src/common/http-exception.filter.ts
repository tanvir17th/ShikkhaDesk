import { ArgumentsHost, Catch, HttpException, HttpStatus, Logger, type ExceptionFilter } from "@nestjs/common";
import type { Response } from "express";
import type { ApiErrorBody, ErrorCode } from "@shikkhadesk/shared";
import { Prisma } from "../generated/prisma/client.js";
import { AppException } from "./app-exception.js";
import { mapDatabaseError } from "./db-errors.js";
import { requestContext } from "./request-context.js";

const BY_STATUS: Partial<Record<number, ErrorCode>> = {
  400: "VALIDATION_FAILED",
  401: "UNAUTHENTICATED",
  403: "FORBIDDEN",
  404: "NOT_FOUND",
  409: "CONFLICT",
  429: "RATE_LIMITED",
};

/**
 * Single error envelope for every failure (SRS 6.2). Internal details are logged with
 * the correlation id and NEVER returned to the client.
 */
@Catch()
export class AllExceptionsFilter implements ExceptionFilter {
  private readonly logger = new Logger("Exceptions");

  catch(exception: unknown, host: ArgumentsHost) {
    const res = host.switchToHttp().getResponse<Response>();
    const correlationId = requestContext.get()?.correlationId ?? "unknown";
    let status = HttpStatus.INTERNAL_SERVER_ERROR;
    let code: ErrorCode = "INTERNAL";
    let message = "Something went wrong. Please try again.";
    let details: { path: string; message: string }[] | undefined;

    if (exception instanceof AppException) {
      status = exception.getStatus();
      code = exception.code;
      message = (exception.getResponse() as { message: string }).message;
      details = exception.details;
    } else if (exception instanceof HttpException) {
      status = exception.getStatus();
      code = BY_STATUS[status] ?? (status >= 500 ? "INTERNAL" : "FORBIDDEN");
      const body = exception.getResponse();
      const raw = typeof body === "string" ? body : (body as { message?: unknown }).message;
      if (status === 400 && Array.isArray(raw)) {
        // StandardSchemaValidationPipe formats issues as "path: message".
        message = "Some fields need attention.";
        details = raw.map((m: string) => {
          const idx = m.indexOf(": ");
          return idx > 0 ? { path: m.slice(0, idx), message: m.slice(idx + 2) } : { path: "", message: m };
        });
      } else if (status < 500 && typeof raw === "string") {
        message = raw;
      }
    } else if (exception instanceof Prisma.PrismaClientKnownRequestError) {
      const mapped = mapDatabaseError(exception);
      if (mapped) {
        code = mapped.code;
        message = mapped.message;
        status = code === "CONFLICT" ? HttpStatus.CONFLICT : code === "VALIDATION_FAILED" ? HttpStatus.BAD_REQUEST : HttpStatus.FORBIDDEN;
        this.logger.warn({ correlationId, prismaCode: exception.code, db: (exception.meta as { driverAdapterError?: unknown })?.driverAdapterError });
      } else if (exception.code === "P2002" && String((exception.meta as { target?: unknown })?.target ?? "").includes("enrollments_roll_unique")) {
        status = HttpStatus.CONFLICT;
        code = "CONFLICT";
        message = "This roll number is already taken in the section.";
      } else if (exception.code === "P2002") {
        status = HttpStatus.CONFLICT;
        code = "CONFLICT";
        message = "A record with these details already exists.";
      } else if (exception.code === "P2003") {
        status = HttpStatus.BAD_REQUEST;
        code = "VALIDATION_FAILED";
        message = "A referenced record doesn’t exist in this institution.";
      } else if (exception.code === "P2025") {
        status = HttpStatus.NOT_FOUND;
        code = "NOT_FOUND";
        message = "Not found.";
      }
    }

    if (status >= 500) {
      this.logger.error({ correlationId, err: exception instanceof Error ? exception.stack : String(exception) });
    }
    const payload: ApiErrorBody = { error: { code, message, ...(details ? { details } : {}), correlationId } };
    res.status(status).json(payload);
  }
}
