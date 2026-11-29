import { Module } from "@nestjs/common";
import { FileStorageModule } from "../files/files.module.js";
import { IdentityModule } from "../identity/identity.module.js";
import { StudentImportService } from "./student-import.service.js";
import { StudentsController } from "./students.controller.js";
import { StudentsService } from "./students.service.js";

@Module({
  imports: [IdentityModule, FileStorageModule],
  controllers: [StudentsController],
  providers: [StudentsService, StudentImportService],
})
export class StudentModule {}
