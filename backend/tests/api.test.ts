import { createHash } from "node:crypto";
import request from "supertest";

jest.mock("@/db/redis", () => {
  const store = new Map<string, string>();
  const redis = {
    get: jest.fn(async (k: string) => (store.has(k) ? store.get(k)! : null)),
    set: jest.fn(async (k: string, v: string) => {
      store.set(k, v);
      return "OK";
    }),
    del: jest.fn(async (...keys: string[]) => {
      const flat = Array.isArray(keys[0]) ? (keys[0] as unknown as string[]) : keys;
      flat.forEach((k) => store.delete(k));
      return flat.length;
    }),
    ping: jest.fn(async () => "PONG"),
    on: jest.fn(),
  };
  return { redis, createRedisConnection: () => redis };
});

jest.mock("@/queue/queue", () => ({
  DOCUMENT_QUEUE_NAME: "document-processing",
  documentQueue: { getJobCounts: jest.fn().mockResolvedValue({}) },
  enqueueDocumentProcessing: jest.fn().mockResolvedValue({ id: "job-1" }),
}));

jest.mock("@/services/storage.service", () => ({
  storage: {
    save: jest.fn(async (buffer: Buffer) => ({
      storagePath: `mock/${createHash("sha256").update(buffer).digest("hex")}`,
      checksum: createHash("sha256").update(buffer).digest("hex"),
    })),
    read: jest.fn(),
    delete: jest.fn(),
    absolutePath: jest.fn(),
  },
}));

jest.mock("@/db/prisma", () => ({
  prisma: {
    document: {
      create: jest.fn(),
      findFirst: jest.fn().mockResolvedValue(null),
      findMany: jest.fn().mockResolvedValue([]),
      count: jest.fn().mockResolvedValue(0),
      findUnique: jest.fn(),
      update: jest.fn().mockResolvedValue({}),
    },
    extraction: {
      findFirst: jest.fn().mockResolvedValue(null),
      findUniqueOrThrow: jest.fn(),
      update: jest.fn(),
    },
    correction: { create: jest.fn() },
    validationIssue: { deleteMany: jest.fn(), createMany: jest.fn() },
    $transaction: jest.fn(async (ops: unknown[]) => ops),
  },
  ensureVectorSchema: jest.fn().mockResolvedValue(undefined),
}));

import { prisma } from "@/db/prisma";
import { enqueueDocumentProcessing } from "@/queue/queue";
import { createApp } from "@/index";

const API_KEY = "test-api-key";
const app = createApp();

describe("API", () => {
  it("rejects requests without a valid API key", async () => {
    const res = await request(app).get("/api/documents");
    expect(res.status).toBe(401);
  });

  it("accepts an unauthenticated health check", async () => {
    const res = await request(app).get("/health");
    expect(res.status).toBe(200);
  });

  describe("POST /api/documents", () => {
    it("uploads a valid PDF and enqueues processing", async () => {
      (prisma.document.create as jest.Mock).mockResolvedValueOnce({
        id: "doc-1",
        status: "QUEUED",
      });

      const pdfBuffer = Buffer.concat([Buffer.from("%PDF-1.4\n"), Buffer.alloc(32)]);
      const res = await request(app)
        .post("/api/documents")
        .set("x-api-key", API_KEY)
        .attach("files", pdfBuffer, { filename: "invoice.pdf", contentType: "application/pdf" });

      expect(res.status).toBe(201);
      expect(res.body.results[0]).toMatchObject({ documentId: "doc-1", status: "QUEUED" });
      expect(enqueueDocumentProcessing).toHaveBeenCalledWith("doc-1", "upload");
    });

    it("rejects a file with spoofed content (fails magic-byte sniffing) without blocking the rest of the batch", async () => {
      (prisma.document.create as jest.Mock).mockResolvedValueOnce({ id: "doc-2", status: "QUEUED" });

      const fakeImage = Buffer.from([0x4d, 0x5a, 0x90, 0x00, 0x00, 0x00]); // not actually a PNG
      const realPdf = Buffer.concat([Buffer.from("%PDF-1.4\n"), Buffer.alloc(16)]);

      const res = await request(app)
        .post("/api/documents")
        .set("x-api-key", API_KEY)
        .attach("files", fakeImage, { filename: "fake.png", contentType: "image/png" })
        .attach("files", realPdf, { filename: "real.pdf", contentType: "application/pdf" });

      expect(res.status).toBe(201);
      expect(res.body.results.find((r: { originalFilename: string }) => r.originalFilename === "fake.png").status).toBe(
        "REJECTED",
      );
      expect(res.body.results.find((r: { originalFilename: string }) => r.originalFilename === "real.pdf").documentId).toBe(
        "doc-2",
      );
    });

    it("returns 422 when no files are attached", async () => {
      const res = await request(app).post("/api/documents").set("x-api-key", API_KEY);
      expect(res.status).toBe(422);
    });
  });

  describe("GET /api/documents/:id", () => {
    it("returns 404 for an unknown document", async () => {
      (prisma.document.findUnique as jest.Mock).mockResolvedValueOnce(null);
      const res = await request(app).get("/api/documents/unknown-id").set("x-api-key", API_KEY);
      expect(res.status).toBe(404);
    });

    it("returns the document when found", async () => {
      (prisma.document.findUnique as jest.Mock).mockResolvedValueOnce({ id: "doc-3", status: "COMPLETED" });
      const res = await request(app).get("/api/documents/doc-3").set("x-api-key", API_KEY);
      expect(res.status).toBe(200);
      expect(res.body.id).toBe("doc-3");
    });
  });

  describe("POST /api/documents/:id/reprocess", () => {
    it("re-queues a failed document", async () => {
      (prisma.document.findUnique as jest.Mock).mockResolvedValueOnce({ id: "doc-4", status: "FAILED" });
      const res = await request(app).post("/api/documents/doc-4/reprocess").set("x-api-key", API_KEY);
      expect(res.status).toBe(202);
      expect(enqueueDocumentProcessing).toHaveBeenCalledWith("doc-4", "manual-reprocess");
    });

    it("returns 404 when reprocessing an unknown document", async () => {
      (prisma.document.findUnique as jest.Mock).mockResolvedValueOnce(null);
      const res = await request(app).post("/api/documents/unknown/reprocess").set("x-api-key", API_KEY);
      expect(res.status).toBe(404);
    });
  });

  describe("PATCH /api/documents/:id/corrections", () => {
    it("rejects a correction when the document has no extraction yet", async () => {
      (prisma.document.findUnique as jest.Mock).mockResolvedValueOnce({ id: "doc-5", extraction: null });
      const res = await request(app)
        .patch("/api/documents/doc-5/corrections")
        .set("x-api-key", API_KEY)
        .send({ field: "total", newValue: 100 });
      expect(res.status).toBe(422);
    });

    it("rejects an unknown field", async () => {
      const res = await request(app)
        .patch("/api/documents/doc-6/corrections")
        .set("x-api-key", API_KEY)
        .send({ field: "notAField", newValue: 1 });
      expect(res.status).toBe(422);
    });
  });
});
