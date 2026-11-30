import { Injectable } from "@nestjs/common";
import { JobQueue } from "../jobs/job-queue.service.js";
import { AbsenceAlertsService, type AbsenceJob } from "./absence-alerts.service.js";
import { AnnouncementDeliveryService, type AnnouncementJob } from "./announcement-delivery.service.js";

/** The single processor of the `notifications` queue: routes each job by name. */
@Injectable()
export class NotificationJobs {
  constructor(jobs: JobQueue, absence: AbsenceAlertsService, announcements: AnnouncementDeliveryService) {
    jobs.register<unknown>(
      "notifications",
      async (job) => {
        switch (job.name) {
          case "absence-alert":
            return absence.process(job.data as AbsenceJob, job);
          case "announcement-delivery":
            return announcements.process(job.data as AnnouncementJob, job);
          default:
            throw new Error(`unknown notifications job "${job.name}"`);
        }
      },
      4,
    );
  }
}
