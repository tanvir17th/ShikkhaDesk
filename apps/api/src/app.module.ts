import { Module, StandardSchemaValidationPipe } from "@nestjs/common";
import { APP_FILTER, APP_GUARD, APP_PIPE } from "@nestjs/core";
import { ThrottlerModule } from "@nestjs/throttler";
import { ClientIpThrottlerGuard } from "./common/client-ip.js";
import { PermissionsGuard } from "./authz/permissions.guard.js";
import { AllExceptionsFilter } from "./common/http-exception.filter.js";
import { ConfigModule } from "./config/config.module.js";
import { DatabaseModule } from "./database/database.module.js";
import { HealthController } from "./health.controller.js";
import { AuthGuard } from "./identity/auth.guard.js";
import { IdentityModule } from "./identity/identity.module.js";
import { PlatformModule } from "./platform/platform.module.js";
import { TenancyModule } from "./tenancy/tenancy.module.js";
import { AcademicModule } from "./academic/academic.module.js";
import { FileStorageModule } from "./files/files.module.js";
import { InstitutionModule } from "./institution/institution.module.js";
import { StaffModule } from "./staff/staff.module.js";
import { StudentModule } from "./students/students.module.js";
import { AttendanceModule } from "./attendance/attendance.module.js";
import { ExaminationModule } from "./exams/exams.module.js";
import { FinanceModule } from "./finance/finance.module.js";
import { ReportsModule } from "./reports/reports.module.js";
import { AdmissionsModule } from "./admissions/admissions.module.js";
import { TimetableModule } from "./timetable/timetable.module.js";
import { CommunicationModule } from "./communication/communication.module.js";
import { PortalModule } from "./portal/portal.controller.js";
import { InvitationsModule } from "./invitations/invitations.module.js";
import { JobsModule } from "./jobs/job-queue.service.js";
import { PdfModule } from "./pdf/documents.service.js";

/**
 * Modular monolith (SRS 11.1). Future domain modules (Student, Attendance, Finance…)
 * plug in here and use TenantDb only — never CONTROL_DB.
 */
@Module({
  imports: [
    ConfigModule,
    DatabaseModule,
    JobsModule,
    PdfModule,
    // In-memory limiter for now; switch to Redis storage when the API scales horizontally (NFR-003).
    ThrottlerModule.forRoot({
      throttlers: [{ name: "default", ttl: 60_000, limit: 300 }],
      skipIf: () => process.env.THROTTLE_DISABLED === "true",
    }),
    IdentityModule,
    TenancyModule,
    PlatformModule,
    FileStorageModule,
    InstitutionModule,
    AcademicModule,
    StaffModule,
    StudentModule,
    AttendanceModule,
    ExaminationModule,
    FinanceModule,
    ReportsModule,
    AdmissionsModule,
    TimetableModule,
    CommunicationModule,
    PortalModule,
    InvitationsModule,
  ],
  controllers: [HealthController],
  providers: [
    { provide: APP_FILTER, useClass: AllExceptionsFilter },
    // Nest 12 validates @Body({ schema }) etc. with any Standard Schema — our shared Zod schemas.
    { provide: APP_PIPE, useValue: new StandardSchemaValidationPipe({ transform: true }) },
    // Guard order matters: rate limit → authenticate → authorize (deny by default).
    { provide: APP_GUARD, useClass: ClientIpThrottlerGuard },
    { provide: APP_GUARD, useExisting: AuthGuard },
    { provide: APP_GUARD, useClass: PermissionsGuard },
  ],
})
export class AppModule {}
