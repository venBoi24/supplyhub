// @vitest-environment node

import "dotenv/config";

import { PrismaPg } from "@prisma/adapter-pg";
import { createHash, randomUUID } from "node:crypto";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

import { PrismaClient } from "@/generated/prisma/client";
import {
  cancelShipment,
  transitionShipment,
  withdrawAssignment,
} from "@/server/delivery/shipments";
import { offerAssignment } from "@/server/delivery/assignments";
import { getServerEnv } from "@/lib/config/env";

/**
 * The withdrawal and notice-routing defects are transaction-and-recipient defects, so their questions are
 * answered against real rows: does an accepted shipment land back on the board a re-offer is allowed
 * against, and does every account still party to the run receive the notice its position earns?
 *
 * The services under test take their client from the application environment rather than from this file, so
 * the suite runs only when BOTH the sandbox URL and the URL the app would actually resolve are a loopback
 * database whose name is a sandbox. A name alone is not trusted; the direct connection reports its own
 * database on the wire before anything is written.
 */

const testUrl = process.env.TEST_DATABASE_URL ?? "";

function sandboxDatabase(url: string): string | null {
  if (!url) return null;
  let parsed: URL;
  try {
    parsed = new URL(url);
  } catch {
    return null;
  }
  const host = parsed.hostname.replace(/^\[|\]$/g, "");
  const loopback = host === "127.0.0.1" || host === "localhost" || host === "::1";
  const database = decodeURIComponent(parsed.pathname.replace(/^\//, ""));
  return loopback && /^supplyhub_.*test/.test(database) ? database : null;
}

const sandbox = sandboxDatabase(testUrl);
const appUrl = getServerEnv().DATABASE_URL;
const guarded = Boolean(sandbox) && sandboxDatabase(appUrl) === sandbox;

describe.runIf(guarded)("withdrawal and notice routing on the isolated clone", () => {
  const direct = new PrismaClient({
    adapter: new PrismaPg({ connectionString: testUrl, max: 3 }),
    log: ["error"],
  });

  const suffix = randomUUID().slice(0, 8);
  /**
   * A pickup region no courier in this database serves. The withdrawal path hands the reopened shipment to
   * the matcher, and an empty board is the outcome this file can assert without offering a real clone driver
   * a job that exists only for the test.
   */
  const unservedRegion = `QA-unserved-${suffix}`;
  const userIds: string[] = [];
  const vendorIds: string[] = [];
  const orderIds: string[] = [];
  const shipmentIds: string[] = [];
  const courierIds: string[] = [];
  let actorId = "";

  async function createUser(label: string, role: "CUSTOMER" | "VENDOR" | "ADMIN") {
    const user = await direct.user.create({
      data: {
        email: `withdrawal-${label}-${suffix}-${randomUUID().slice(0, 8)}@example.test`,
        name: `QA ${label}`,
        role,
      },
      select: { id: true },
    });
    userIds.push(user.id);
    return user.id;
  }

  /** One order + shipment pair, parked in the status the case starts from, with the assignment it holds. */
  async function createShipment(input: {
    status: "READY_FOR_PICKUP" | "ASSIGNED" | "ACCEPTED" | "FAILED";
    assignment: { courierId: string; acceptedAt: Date | null } | null;
  }) {
    const customer = await createUser("buyer", "CUSTOMER");
    const owner = await createUser("seller", "VENDOR");
    const vendor = await direct.vendor.create({
      data: {
        ownerId: owner,
        name: `QA Studio ${suffix}`,
        slug: `qa-studio-${suffix}-${vendorIds.length + 1}`,
        status: "APPROVED",
      },
      select: { id: true },
    });
    vendorIds.push(vendor.id);

    const order = await direct.order.create({
      data: {
        orderNumber: `QA-W${suffix}-${orderIds.length + 1}`,
        customerId: customer,
        currency: "TZS",
        subtotal: "25000.00",
        total: "25000.00",
        recipientName: "QA Buyer",
        contactEmail: `qa-buyer-${suffix}-${orderIds.length + 1}@example.test`,
        addressLine1: "1 QA Lane",
        city: "Dar es Salaam",
        region: "Dar es Salaam",
        postalCode: "11001",
        countryCode: "TZ",
      },
      select: { id: true },
    });
    orderIds.push(order.id);

    const vendorOrder = await direct.vendorOrder.create({
      data: { orderId: order.id, vendorId: vendor.id, currency: "TZS", subtotal: "25000.00" },
      select: { id: true },
    });

    const shipment = await direct.shipment.create({
      data: {
        shipmentNumber: `QA-SHP-${suffix}-${shipmentIds.length + 1}`,
        orderId: order.id,
        vendorOrderId: vendorOrder.id,
        vendorId: vendor.id,
        status: input.status,
        providerType: "SUPPLYHUB_COURIER",
        deliveryMethod: "DELIVERY",
        currency: "TZS",
        pickupName: `QA Studio ${suffix}`,
        pickupAddressLine1: "1 QA Lane",
        pickupCity: "Dar es Salaam",
        pickupRegion: unservedRegion,
        pickupCountryCode: "TZ",
        recipientName: "QA Buyer",
        dropoffAddressLine1: "2 QA Lane",
        dropoffCity: "Dar es Salaam",
        dropoffRegion: "Dar es Salaam",
        dropoffCountryCode: "TZ",
      },
      select: { id: true },
    });
    shipmentIds.push(shipment.id);

    if (input.assignment) {
      await direct.shipmentAssignment.create({
        data: {
          shipmentId: shipment.id,
          courierId: input.assignment.courierId,
          status: input.assignment.acceptedAt ? "ACCEPTED" : "PENDING",
          isActive: true,
          acceptedAt: input.assignment.acceptedAt,
          expiresAt: input.assignment.acceptedAt ? null : new Date(Date.now() + 120_000),
        },
      });
    }

    return { shipmentId: shipment.id, customerId: customer, vendorId: vendor.id, ownerId: owner };
  }

  /**
   * An approved courier whose identity an administrator has already settled. Every offer path reads the
   * captures on file rather than any status a client shows, so the fixture carries the three approved
   * slots instead of leaving a case frozen on paperwork.
   */
  async function createCourier(label: string, phone: string) {
    const user = await createUser(label, "CUSTOMER");
    const courier = await direct.courierProfile.create({
      data: {
        userId: user,
        legalName: `QA ${label}`,
        phone,
        region: "Dar es Salaam",
        district: "Kinondoni",
        status: "APPROVED",
      },
      select: { id: true },
    });
    courierIds.push(courier.id);

    const application = await direct.courierApplication.create({
      data: {
        courierId: courier.id,
        status: "APPROVED",
        submittedAt: new Date(),
        reviewedAt: new Date(),
      },
      select: { id: true },
    });
    for (const type of ["NATIONAL_ID_FRONT", "NATIONAL_ID_BACK", "SELFIE"] as const) {
      const storageKey = `qa-courier/${suffix}/${courier.id}/${type.toLowerCase()}`;
      await direct.courierDocument.create({
        data: {
          courierApplicationId: application.id,
          type,
          storageKey,
          contentType: "image/jpeg",
          byteSize: 1024,
          contentHash: createHash("sha256").update(storageKey).digest("hex"),
          status: "APPROVED",
          reviewedAt: new Date(),
        },
      });
    }

    return { courierId: courier.id, userId: user };
  }

  /** Every notice this workflow wrote for one shipment, keyed by the id inside its dedupe key. */
  function noticesFor(shipmentId: string) {
    return direct.notification.findMany({
      where: { dedupeKey: { startsWith: `shipment:${shipmentId}:` } },
      orderBy: { createdAt: "asc" },
      select: { userId: true, type: true, dedupeKey: true },
    });
  }

  beforeAll(async () => {
    actorId = await createUser("actor", "ADMIN");

    const [onWire] = await direct.$queryRaw<{ db: string }[]>`SELECT current_database() AS db`;
    if (onWire?.db !== sandbox) {
      throw new Error(
        `refusing to run: the sandbox connection reported "${onWire?.db ?? "nothing"}"`,
      );
    }
    // The services write through the application's own resolved URL, so that is the value guarded above.
    expect(sandboxDatabase(appUrl)).toBe(sandbox);
  });

  afterAll(async () => {
    // Every notice these cases can write is keyed to the shipment it describes, including the ones
    // addressed to accounts this file does not own (an escalated administrator, a clone courier offered a
    // job before the board came up empty). Provenance-only deletion: a row is removed because this file's
    // shipment id is inside its key, never because an inbox looked busy.
    const mine = shipmentIds.map((id) => ({
      dedupeKey: { startsWith: `shipment:${id}:` },
    }));

    await direct.notification.deleteMany({
      where: { OR: [{ userId: { in: userIds } }, ...mine] },
    });
    await direct.shipmentAssignment.deleteMany({ where: { shipmentId: { in: shipmentIds } } });
    await direct.shipmentStatusHistory.deleteMany({ where: { shipmentId: { in: shipmentIds } } });
    await direct.auditLog.deleteMany({
      where: { OR: [{ targetId: { in: shipmentIds } }, { actorId: { in: userIds } }] },
    });
    await direct.shipment.deleteMany({ where: { id: { in: shipmentIds } } });
    await direct.vendorOrder.deleteMany({ where: { orderId: { in: orderIds } } });
    await direct.order.deleteMany({ where: { id: { in: orderIds } } });
    await direct.courierDocument.deleteMany({
      where: { courierApplication: { courierId: { in: courierIds } } },
    });
    await direct.courierApplication.deleteMany({ where: { courierId: { in: courierIds } } });
    await direct.courierProfile.deleteMany({ where: { id: { in: courierIds } } });
    await direct.vendor.deleteMany({ where: { id: { in: vendorIds } } });
    await direct.user.deleteMany({ where: { id: { in: userIds } } });

    // Only this file's rows were removed, and none of them survive it.
    expect(
      await direct.notification.count({ where: { OR: [{ userId: { in: userIds } }, ...mine] } }),
    ).toBe(0);
    expect(await direct.shipment.count({ where: { id: { in: shipmentIds } } })).toBe(0);
    expect(await direct.order.count({ where: { id: { in: orderIds } } })).toBe(0);
    expect(await direct.user.count({ where: { id: { in: userIds } } })).toBe(0);
    expect(
      await direct.courierApplication.count({ where: { courierId: { in: courierIds } } }),
    ).toBe(0);
    await direct.$disconnect();
  });

  it("returns an accepted shipment to the board and leaves no active assignment", async () => {
    const driver = await createCourier("accepted-driver", "+255700000111");
    const { shipmentId, ownerId } = await createShipment({
      status: "ACCEPTED",
      assignment: { courierId: driver.courierId, acceptedAt: new Date() },
    });

    expect(await withdrawAssignment(shipmentId, actorId)).toEqual({ ok: true });

    const shipment = await direct.shipment.findUniqueOrThrow({
      where: { id: shipmentId },
      select: { status: true },
    });
    expect(shipment.status).toBe("READY_FOR_PICKUP");
    expect(await direct.shipmentAssignment.count({ where: { shipmentId, isActive: true } })).toBe(
      0,
    );

    const assignment = await direct.shipmentAssignment.findFirstOrThrow({
      where: { shipmentId },
      select: { status: true, isActive: true },
    });
    expect(assignment).toMatchObject({ status: "CANCELLED", isActive: false });

    // The driver who held the job is told, and only once.
    const withdrawn = (await noticesFor(shipmentId)).filter(
      (row) => row.type === "shipment.assignment_withdrawn",
    );
    expect(withdrawn).toHaveLength(1);
    expect(withdrawn.map((row) => row.userId)).toEqual([driver.userId]);

    // And the matcher really did take the shipment back: it searched this board, found nobody in range of a
    // pickup region no courier serves, and reported it empty to the shop — the same read a seller's own
    // driver offer would have to pass. How many administrators the escalation reaches is this database's
    // admin census, not a rule under test, so the shop's one notice and the per-recipient keys are asserted.
    const exhausted = (await noticesFor(shipmentId)).filter(
      (row) => row.type === "shipment.no_driver",
    );
    expect(exhausted.filter((row) => row.userId === ownerId)).toHaveLength(1);
    expect(new Set(exhausted.map((row) => row.dedupeKey)).size).toBe(exhausted.length);
  });

  it("returns an unanswered offer to the board and hands it to the matcher without telling anyone", async () => {
    const driver = await createCourier("idle-driver", "+255700000222");
    const { shipmentId } = await createShipment({
      status: "ASSIGNED",
      assignment: { courierId: driver.courierId, acceptedAt: null },
    });

    expect(await withdrawAssignment(shipmentId, actorId)).toEqual({ ok: true });

    expect((await direct.shipment.findUniqueOrThrow({ where: { id: shipmentId } })).status).toBe(
      "READY_FOR_PICKUP",
    );
    // An offer nobody answered is not news to the driver it was sitting with.
    expect((await noticesFor(shipmentId)).filter((row) => row.userId === driver.userId)).toEqual(
      [],
    );
  });

  it("re-offers the reopened shipment to a driver through the existing workflow", async () => {
    const holder = await createCourier("reoffer-holder", "+255700000333");
    const taker = await createCourier("reoffer-taker", "+255700000334");
    const { shipmentId } = await createShipment({
      status: "ACCEPTED",
      assignment: { courierId: holder.courierId, acceptedAt: new Date() },
    });

    // Before the fix this pair could not work: the shipment stayed `ACCEPTED`, and an offer against an
    // accepted shipment is refused on state, so the shop had a job nobody held.
    expect(await withdrawAssignment(shipmentId, actorId)).toEqual({ ok: true });

    const reoffered = await offerAssignment({
      shipmentId,
      courierId: taker.courierId,
      assignedById: actorId,
    });
    expect(reoffered.error).not.toBe("invalid_state");
    expect(reoffered.ok).toBe(true);

    const live = await direct.shipmentAssignment.findFirstOrThrow({
      where: { shipmentId, isActive: true },
      select: { courierId: true, status: true },
    });
    expect(live).toMatchObject({ courierId: taker.courierId, status: "PENDING" });

    // The new offer is news to the driver it names and to nobody who just lost it.
    const offers = (await noticesFor(shipmentId)).filter((row) => row.type === "shipment.offer");
    expect(offers.map((row) => row.userId)).toEqual([taker.userId]);
  });

  it("refuses a withdrawal of a job nobody holds and writes nothing", async () => {
    const { shipmentId } = await createShipment({
      status: "READY_FOR_PICKUP",
      assignment: null,
    });
    const before = await direct.shipment.findUniqueOrThrow({ where: { id: shipmentId } });

    expect(await withdrawAssignment(shipmentId, actorId)).toEqual({
      ok: false,
      error: "no_active_assignment",
    });

    const after = await direct.shipment.findUniqueOrThrow({ where: { id: shipmentId } });
    expect(after.status).toBe(before.status);
    expect(after.updatedAt.getTime()).toBe(before.updatedAt.getTime());
    expect(await noticesFor(shipmentId)).toEqual([]);
  });

  it("cannot stack a second notice or a second re-offer by withdrawing twice", async () => {
    const driver = await createCourier("repeat-driver", "+255700000444");
    const { shipmentId } = await createShipment({
      status: "ACCEPTED",
      assignment: { courierId: driver.courierId, acceptedAt: new Date() },
    });

    expect(await withdrawAssignment(shipmentId, actorId)).toEqual({ ok: true });
    expect(await direct.notification.count({ where: { userId: driver.userId } })).toBe(1);

    expect(await withdrawAssignment(shipmentId, actorId)).toEqual({
      ok: false,
      error: "no_active_assignment",
    });

    expect(await direct.notification.count({ where: { userId: driver.userId } })).toBe(1);
    expect(await direct.shipmentAssignment.count({ where: { shipmentId, isActive: true } })).toBe(
      0,
    );
    expect((await direct.shipment.findUniqueOrThrow({ where: { id: shipmentId } })).status).toBe(
      "READY_FOR_PICKUP",
    );
  });

  it("tells the buyer and a seller's own driver when their run is cancelled", async () => {
    const driver = await createCourier("managed-driver", "+255700000555");
    const { shipmentId, customerId, vendorId } = await createShipment({
      status: "ACCEPTED",
      assignment: { courierId: driver.courierId, acceptedAt: new Date() },
    });
    // The claim is what makes this driver someone's own, and it changes nothing about who is told.
    await direct.courierProfile.update({ where: { id: driver.courierId }, data: { vendorId } });

    expect(await cancelShipment(shipmentId, actorId, "Buyer cancelled")).toEqual({ ok: true });

    const cancelled = (await noticesFor(shipmentId)).filter(
      (row) => row.type === "shipment.cancelled",
    );
    expect(cancelled.map((row) => row.userId).sort()).toEqual([customerId, driver.userId].sort());
    expect(new Set(cancelled.map((row) => row.dedupeKey)).size).toBe(2);
  });

  it("tells the driver, the buyer and the shop on a return", async () => {
    const driver = await createCourier("return-driver", "+255700000777");
    const { shipmentId, customerId, ownerId } = await createShipment({
      status: "FAILED",
      assignment: { courierId: driver.courierId, acceptedAt: new Date() },
    });

    expect(
      await transitionShipment({
        shipmentId,
        to: "RETURNED",
        actorId,
        actorRole: "ADMIN",
      }),
    ).toEqual({ ok: true });

    const returned = (await noticesFor(shipmentId)).filter(
      (row) => row.type === "shipment.returned",
    );
    // The buyer and the shop were on the return list already; the driver carrying the parcel is the fix.
    expect(returned.map((row) => row.userId).sort()).toEqual(
      [customerId, driver.userId, ownerId].sort(),
    );
  });

  it("never routes an independent driver's notice to an unrelated account", async () => {
    const bystander = await createCourier("bystander", "+255700000999");
    const driver = await createCourier("independent", "+255700001000");
    const { shipmentId, ownerId } = await createShipment({
      status: "ACCEPTED",
      assignment: { courierId: driver.courierId, acceptedAt: new Date() },
    });

    expect(await cancelShipment(shipmentId, actorId, "Out of stock")).toEqual({ ok: true });

    const told = (await noticesFor(shipmentId)).map((row) => row.userId);
    expect(told).toContain(driver.userId);
    expect(told).not.toContain(bystander.userId);
    expect(told).not.toContain(actorId);
    // The shop's own list is a separate rule and is untouched by this fix; a cancellation does not carry it.
    expect(told).not.toContain(ownerId);
  });

  it("holds one row per recipient and event when the same event arrives twice", async () => {
    const driver = await createCourier("repeat-notice", "+255700001222");
    const { shipmentId } = await createShipment({
      status: "ACCEPTED",
      assignment: { courierId: driver.courierId, acceptedAt: new Date() },
    });

    expect(await cancelShipment(shipmentId, actorId, "Buyer cancelled")).toEqual({ ok: true });
    const keys = (await noticesFor(shipmentId)).map((row) => row.dedupeKey);
    expect(new Set(keys).size).toBe(keys.length);

    // A second cancellation of a cancelled shipment is refused by the state guard, so no second notice.
    expect(await cancelShipment(shipmentId, actorId, "Buyer cancelled")).toEqual({
      ok: false,
      error: "invalid_transition",
    });
    expect((await noticesFor(shipmentId)).map((row) => row.dedupeKey).sort()).toEqual(
      keys.slice().sort(),
    );

    // And the key itself is what stops a replay that got past the guard: the unique index rejects it.
    const replayed = keys.find((key) => key?.includes(driver.userId));
    expect(replayed).toBeTruthy();
    await expect(
      direct.notification.create({
        data: {
          userId: driver.userId,
          type: "shipment.cancelled",
          titleKey: "delivery.notifications.cancelled.title",
          bodyKey: "delivery.notifications.cancelled.body",
          dedupeKey: replayed as string,
        },
      }),
    ).rejects.toThrow();
  });
});
