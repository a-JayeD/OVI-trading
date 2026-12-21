/**
 * Document repository: uploader attribution and version history.
 * A new version replaces the current one atomically, inherits its links and
 * confidentiality, and removing the newest version restores the previous one.
 */
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { createTestDb, rejects, type Query, type TestDb } from "../helpers/db";
import { createTeam, one, readyVehicle, type Team } from "../helpers/fixtures";

let db: TestDb;
let team: Team;
let vehicleId: string;
let otherVehicleId: string;
let seq = 0;

const doc = (q: Query, extra: Record<string, unknown> = {}) => {
  seq += 1;
  const row: Record<string, unknown> = {
    category: "import", title: `Bill of entry ${seq}`, storage_path: `documents/test-${seq}.pdf`, file_name: `boe-${seq}.pdf`,
    mime_type: "application/pdf", size_bytes: 1024, vehicle_id: vehicleId, ...extra,
  };
  const cols = Object.keys(row);
  return one<{ id: string; version: number; vehicle_id: string; is_confidential: boolean; uploaded_by: string | null }>(
    q,
    `insert into public.documents (${cols.join(", ")}) values (${cols.map((_, i) => `$${i + 1}`).join(", ")})
     returning id, version, vehicle_id, is_confidential, uploaded_by`,
    Object.values(row),
  );
};

const state = (id: string) =>
  db.sys<{ superseded_at: Date | null; superseded_by_id: string | null; removed_at: Date | null }>(
    "select superseded_at, superseded_by_id, removed_at from public.documents where id = $1", [id],
  ).then((r) => r[0]!);

beforeAll(async () => {
  db = await createTestDb();
  team = await createTeam(db);
  vehicleId = await readyVehicle(db, team);
  otherVehicleId = await readyVehicle(db, team);
});
afterAll(() => db.close());

describe("uploader attribution", () => {
  it("stamps uploaded_by from the session so uploaders can find their own files", async () => {
    const me = await db.as(team.rep, (q) => one<{ id: string }>(q, "select app.me() as id"));
    const d = await db.as(team.rep, (q) => doc(q));
    expect(d.uploaded_by).toBe(me.id);
    // The rep holds documents.upload but not documents.view: own files only.
    expect(await db.as(team.rep, (q) => q("select id from public.documents where id = $1", [d.id]))).toHaveLength(1);
    const theirs = await db.as(team.inventory, (q) => doc(q));
    expect(await db.as(team.rep, (q) => q("select id from public.documents where id = $1", [theirs.id]))).toHaveLength(0);
  });

  it("cannot be spoofed", async () => {
    const other = await db.as(team.inventory, (q) => one<{ id: string }>(q, "select app.me() as id"));
    await rejects(db.as(team.rep, (q) => doc(q, { uploaded_by: other.id })), /permission denied/);
  });

  it("stamps vehicle photos too", async () => {
    const me = await db.as(team.inventory, (q) => one<{ id: string }>(q, "select app.me() as id"));
    const img = await db.as(team.inventory, (q) =>
      one<{ uploaded_by: string }>(
        q,
        `insert into public.vehicle_images (vehicle_id, storage_path, mime_type, size_bytes)
         values ($1, 'vehicles/test-photo.jpg', 'image/jpeg', 2048) returning uploaded_by`,
        [vehicleId],
      ),
    );
    expect(img.uploaded_by).toBe(me.id);
  });
});

describe("document versions", () => {
  let v1: string;
  let v2: string;

  it("a new version supersedes the current one and inherits its links", async () => {
    const first = await db.as(team.inventory, (q) => doc(q, { version: 5 }));
    expect(first.version).toBe(1); // version numbers are assigned, not chosen
    v1 = first.id;
    const second = await db.as(team.inventory, (q) =>
      doc(q, { previous_version_id: v1, vehicle_id: otherVehicleId, version: 9 }),
    );
    v2 = second.id;
    expect(second.version).toBe(2);
    expect(second.vehicle_id).toBe(vehicleId);
    const s = await state(v1);
    expect(s.superseded_by_id).toBe(v2);
    expect(s.superseded_at).not.toBeNull();
    expect((await state(v2)).superseded_at).toBeNull();
  });

  it("only the current version can be replaced (no forks)", async () => {
    await rejects(
      db.as(team.inventory, (q) => doc(q, { previous_version_id: v1 })),
      /no longer the current version/,
    );
  });

  it("supersession cannot be changed directly", async () => {
    await rejects(
      db.as(team.gm, (q) => q("update public.documents set superseded_at = null, superseded_by_id = null where id = $1", [v1])),
      /permission denied/,
    );
  });

  it("removing the newest version restores the previous one", async () => {
    await db.as(team.gm, (q) =>
      q("update public.documents set removed_at = now(), removed_by = app.me(), removal_reason = 'Wrong file' where id = $1", [v2]),
    );
    const s = await state(v1);
    expect(s.superseded_at).toBeNull();
    expect(s.superseded_by_id).toBeNull();
    // …and it can now be replaced again.
    const v3 = await db.as(team.inventory, (q) => doc(q, { previous_version_id: v1 }));
    expect(v3.version).toBe(2);
  });

  it("removed documents cannot be replaced", async () => {
    const d = await db.as(team.inventory, (q) => doc(q));
    await db.as(team.gm, (q) =>
      q("update public.documents set removed_at = now(), removed_by = app.me(), removal_reason = 'Duplicate' where id = $1", [d.id]),
    );
    await rejects(db.as(team.gm, (q) => doc(q, { previous_version_id: d.id })), /no longer the current version/);
  });

  it("a new version of a confidential document stays confidential", async () => {
    const secret = await db.as(team.gm, (q) => doc(q, { is_confidential: true }));
    const next = await db.as(team.gm, (q) => doc(q, { previous_version_id: secret.id, is_confidential: false }));
    expect(next.is_confidential).toBe(true);
  });

  it("users who cannot see a document cannot version it", async () => {
    const theirs = await db.as(team.inventory, (q) => doc(q));
    await rejects(db.as(team.rep, (q) => doc(q, { previous_version_id: theirs.id })), /no longer the current version/);
  });
});
