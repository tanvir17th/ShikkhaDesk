import { Module } from "@nestjs/common";
import { IdentityModule } from "../identity/identity.module.js";
import { FilesController } from "./files.controller.js";
import { FilesService } from "./files.service.js";
import { ObjectStorage } from "./object-storage.service.js";

@Module({
  imports: [IdentityModule],
  controllers: [FilesController],
  providers: [ObjectStorage, FilesService],
  exports: [FilesService, ObjectStorage],
})
export class FileStorageModule {}
