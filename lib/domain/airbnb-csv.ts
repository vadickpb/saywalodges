import { z } from "zod";
import { stayDetailsSchema } from "./stay-details";

export type AirbnbGuest = { code: string; name: string | null; phone: string | null; party: number | null };
export type AirbnbCsvRow = { line: number; code: string | null } & (
  | { status: "valid"; guest: AirbnbGuest; listing: string; start: string; end: string; warnings?: string[] }
  | { status: "ignored" | "error"; reason: string }
);
// Shared calendar RPC input/output contracts; CSV parsing lives in airbnb-export.ts.
export const airbnbGuestSchema = stayDetailsSchema.pick({ name: true, phone: true, party: true }).extend({ code: z.string().regex(/^HM[A-Z0-9]{6,18}$/) });
export type AirbnbImportStatus = "ready" | "complete" | "missing" | "error" | "ignored" | "updated";
export type AirbnbImportRow = { line: number; code: string | null; name?: string | null; status: AirbnbImportStatus; reason?: string; warnings?: string[] };
export const airbnbMappingSchema = z.array(z.object({ listing: z.string().max(1000), unitId: z.guid() }).strict()).max(5000).refine((items) => new Set(items.map((i) => i.listing)).size === items.length);
export type AirbnbListingMapping = z.infer<typeof airbnbMappingSchema>;
