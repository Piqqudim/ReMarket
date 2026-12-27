/**
 * @deprecated Compatibility alias for the canonical
 * /api/admin/businesses/[id]/products endpoint.
 * Keep this path so older Admin clients do not break while all business
 * product creation/listing logic remains in one place.
 */
export { GET, POST } from "../../[id]/products/route";
