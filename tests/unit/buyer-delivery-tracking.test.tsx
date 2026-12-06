/* eslint-disable @typescript-eslint/no-explicit-any -- Fake Prisma facade for buyer tracking tests; no database is contacted. */

import { render, screen } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";

import { defaultTranslator } from "@/i18n/dictionary";

const state = vi.hoisted(() => ({ shipments: [] as any[], calls: [] as any[] }));

vi.mock("@/server/db/client", () => {
  function matches(where: any, row: any): boolean {
    if (!where) return true;
    if (where.id && row.id !== where.id) return false;
    if (where.orderId && row.orderId !== where.orderId) return false;
    if (where.order?.customerId && row.customerId !== where.order.customerId) return false;
    return true;
  }

  const db = {
    shipment: {
      findMany: async (args: any) => {
        state.calls.push(args);
        const rows = state.shipments.filter((row) => matches(args.where, row));
        rows.sort((a, b) =>
          args.orderBy?.createdAt === "asc"
            ? a.createdAt.getTime() - b.createdAt.getTime()
            : b.createdAt.getTime() - a.createdAt.getTime(),
        );
        return typeof args.take === "number" ? rows.slice(0, args.take) : rows;
      },
      findFirst: async (args: any) => {
        state.calls.push(args);
        return state.shipments.find((row) => matches(args.where, row)) ?? null;
      },
    },
  };

  return { getDatabase: () => db };
});

import { ShipmentStatusBadge } from "@/components/delivery/shipment-status-badge";
import { ShipmentTimeline } from "@/components/delivery/shipment-timeline";
import {
  getBuyerShipment,
  listBuyerOrderShipments,
  listBuyerShipments,
} from "@/server/delivery/queries";

interface FakeShipment {
  id: string;
  shipmentNumber: string;
  vendorOrderId: string;
  orderId: string;
  customerId: string;
  status: string;
  providerType: string;
  createdAt: Date;
  updatedAt: Date;
  deliveredAt: Date | null;
  cancelledAt: Date | null;
  returnedAt: Date | null;
  deliveryFee: string;
  currency: string;
  vendor: { id: string; name: string; slug: string };
  order: { orderNumber: string };
  assignments: unknown[];
  statusHistory: Array<{
    id: string;
    fromStatus: string | null;
    toStatus: string;
    note: string | null;
    createdAt: Date;
  }>;
  items: unknown[];
}

function shipment(overrides: Partial<FakeShipment> & Pick<FakeShipment, "id">): FakeShipment {
  return {
    shipmentNumber: `SHP-${overrides.id.toUpperCase()}`,
    vendorOrderId: `vendor-order-${overrides.id}`,
    orderId: "order-1",
    customerId: "buyer-1",
    status: "IN_TRANSIT",
    providerType: "SUPPLYHUB_COURIER",
    createdAt: new Date("2026-11-20T09:00:00.000Z"),
    updatedAt: new Date("2026-11-21T09:00:00.000Z"),
    deliveredAt: null,
    cancelledAt: null,
    returnedAt: null,
    deliveryFee: "5000",
    currency: "TZS",
    vendor: { id: "vendor-1", name: "Kanga Studio", slug: "kanga-studio" },
    order: { orderNumber: "SH-1001" },
    assignments: [],
    statusHistory: [],
    items: [],
    ...overrides,
  };
}

const timeline = [
  {
    id: "event-1",
    fromStatus: null,
    toStatus: "PENDING",
    note: null,
    createdAt: new Date("2026-11-20T09:00:00.000Z"),
  },
  {
    id: "event-2",
    fromStatus: "PENDING",
    toStatus: "PICKED_UP",
    note: "Package collected from the studio.",
    createdAt: new Date("2026-11-21T10:30:00.000Z"),
  },
  {
    id: "event-3",
    fromStatus: "PICKED_UP",
    toStatus: "DELIVERED",
    note: null,
    createdAt: new Date("2026-11-22T14:05:00.000Z"),
  },
];

beforeEach(() => {
  state.calls = [];
  state.shipments = [
    shipment({
      id: "shp-a",
      orderId: "order-1",
      vendorOrderId: "vo-a",
      customerId: "buyer-1",
      status: "DELIVERED",
      deliveredAt: new Date("2026-11-22T14:05:00.000Z"),
      vendor: { id: "vendor-a", name: "Kanga Studio", slug: "kanga-studio" },
      statusHistory: timeline,
    }),
    shipment({
      id: "shp-b",
      orderId: "order-1",
      vendorOrderId: "vo-b",
      customerId: "buyer-1",
      status: "PICKED_UP",
      createdAt: new Date("2026-11-20T11:00:00.000Z"),
      vendor: { id: "vendor-b", name: "Miti Craft", slug: "miti-craft" },
      order: { orderNumber: "SH-1001" },
    }),
    shipment({
      id: "shp-other",
      orderId: "order-9",
      vendorOrderId: "vo-z",
      customerId: "buyer-2",
      status: "IN_TRANSIT",
      order: { orderNumber: "SH-9999" },
    }),
  ];
});

describe("buyer shipment list scoping", () => {
  it("returns only shipments for the authenticated buyer", async () => {
    const rows = await listBuyerShipments("buyer-1");

    expect(rows.map((row) => row.id).sort()).toEqual(["shp-a", "shp-b"]);
    const where = state.calls.at(-1)?.where;
    expect(where).toEqual({ order: { customerId: "buyer-1" } });
    expect(rows.some((row) => row.id === "shp-other")).toBe(false);
  });

  it("returns nothing for a buyer with no shipments", async () => {
    await expect(listBuyerShipments("buyer-with-none")).resolves.toEqual([]);
  });

  it("never returns another buyer's shipment when the id is known", async () => {
    const own = await getBuyerShipment("buyer-1", "shp-a");
    expect(own?.id).toBe("shp-a");

    const stolen = await getBuyerShipment("buyer-2", "shp-a");
    expect(stolen).toBeNull();

    const where = state.calls.at(-1)?.where;
    expect(where).toEqual({ id: "shp-a", order: { customerId: "buyer-2" } });
  });

  it("returns null for a shipment id that does not exist", async () => {
    await expect(getBuyerShipment("buyer-1", "shp-missing")).resolves.toBeNull();
  });
});

describe("multi-vendor order shipments", () => {
  it("returns one independent shipment per vendor order", async () => {
    const rows = await listBuyerOrderShipments("buyer-1", "order-1");

    expect(rows).toHaveLength(2);
    expect(rows.map((row) => row.vendorOrderId)).toEqual(["vo-a", "vo-b"]);
    expect(new Set(rows.map((row) => row.vendor.name))).toEqual(
      new Set(["Kanga Studio", "Miti Craft"]),
    );
    expect(new Set(rows.map((row) => row.id)).size).toBe(2);

    const where = state.calls.at(-1)?.where;
    expect(where).toEqual({ orderId: "order-1", order: { customerId: "buyer-1" } });
  });

  it("does not leak shipments from a different order", async () => {
    const rows = await listBuyerOrderShipments("buyer-1", "order-9");
    expect(rows).toEqual([]);
  });

  it("does not return an order's shipments to a different buyer", async () => {
    const rows = await listBuyerOrderShipments("buyer-2", "order-1");
    expect(rows).toEqual([]);
  });
});

describe("buyer tracking timeline", () => {
  const formatDate = (value: Date | number | string) => new Date(value).toISOString();

  it("renders the real status history in order with notes", async () => {
    const detail = await getBuyerShipment("buyer-1", "shp-a");
    expect(detail).not.toBeNull();

    render(
      <ShipmentTimeline
        events={detail!.statusHistory}
        t={defaultTranslator}
        formatDate={formatDate}
        emptyLabel="No tracking updates yet."
      />,
    );

    const items = screen.getAllByRole("listitem");
    expect(items).toHaveLength(3);
    expect(items[0]).toHaveTextContent("Pending");
    expect(items[1]).toHaveTextContent("Picked up");
    expect(items[1]).toHaveTextContent("Package collected from the studio.");
    expect(items[2]).toHaveTextContent("Delivered");
    expect(items[2]).toHaveTextContent("2026-11-22T14:05:00.000Z");
  });

  it("shows the empty label when no history exists", () => {
    render(
      <ShipmentTimeline
        events={[]}
        t={defaultTranslator}
        formatDate={formatDate}
        emptyLabel="No tracking updates yet."
      />,
    );

    expect(screen.getByText("No tracking updates yet.")).toBeInTheDocument();
    expect(screen.queryByRole("listitem")).not.toBeInTheDocument();
  });

  it("labels delivered, failed and cancelled shipment states", () => {
    const { rerender } = render(<ShipmentStatusBadge status="DELIVERED" t={defaultTranslator} />);
    expect(screen.getByText("Delivered")).toBeInTheDocument();

    rerender(<ShipmentStatusBadge status="FAILED" t={defaultTranslator} />);
    expect(screen.getByText("Failed")).toBeInTheDocument();

    rerender(<ShipmentStatusBadge status="CANCELLED" t={defaultTranslator} />);
    expect(screen.getByText("Cancelled")).toBeInTheDocument();
  });
});
