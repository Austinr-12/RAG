import { beforeEach, describe, expect, it, vi } from "vitest";

// Why: getOrCreateUser decides which database row a Clerk session maps to,
// including the relink of an existing row to a re-created Clerk account. That
// rule is security-critical (relink on an unverified address = account
// takeover), so it is pinned here with Clerk and Prisma both mocked — no
// network, no database.
const mocks = vi.hoisted(() => ({
  auth: vi.fn(),
  currentUser: vi.fn(),
  findUnique: vi.fn(),
  upsert: vi.fn(),
  update: vi.fn(),
}));

vi.mock("@clerk/nextjs/server", () => ({
  auth: mocks.auth,
  currentUser: mocks.currentUser,
}));

vi.mock("@/lib/prisma", () => ({
  prisma: {
    user: {
      findUnique: mocks.findUnique,
      upsert: mocks.upsert,
      update: mocks.update,
    },
  },
}));

import { UnauthenticatedError, getOrCreateUser } from "./getOrCreateUser";

const CLERK_ID = "user_new";
const ROW = { id: "cmfuser000000000000000001", clerkId: CLERK_ID };

function address(emailAddress: string, status: "verified" | "unverified") {
  return { emailAddress, verification: { status } };
}

function uniqueViolation() {
  return Object.assign(new Error("Unique constraint failed"), { code: "P2002" });
}

describe("getOrCreateUser", () => {
  beforeEach(() => {
    vi.resetAllMocks();
    mocks.auth.mockResolvedValue({ userId: CLERK_ID });
    mocks.findUnique.mockResolvedValue(null);
    mocks.upsert.mockResolvedValue(ROW);
  });

  it("throws UnauthenticatedError when there is no session", async () => {
    mocks.auth.mockResolvedValue({ userId: null });
    await expect(getOrCreateUser()).rejects.toBeInstanceOf(UnauthenticatedError);
    expect(mocks.findUnique).not.toHaveBeenCalled();
  });

  it("returns the existing row without asking Clerk for the profile", async () => {
    mocks.findUnique.mockResolvedValue(ROW);
    await expect(getOrCreateUser()).resolves.toEqual(ROW);
    expect(mocks.currentUser).not.toHaveBeenCalled();
    expect(mocks.upsert).not.toHaveBeenCalled();
  });

  it("stores the verified address on first sign-in, even if it is not listed first", async () => {
    mocks.currentUser.mockResolvedValue({
      emailAddresses: [
        address("typed@example.com", "unverified"),
        address("owner@example.com", "verified"),
      ],
    });
    await expect(getOrCreateUser()).resolves.toEqual(ROW);
    expect(mocks.upsert).toHaveBeenCalledTimes(1);
    expect(mocks.upsert.mock.calls[0][0]).toMatchObject({
      where: { clerkId: CLERK_ID },
      create: { clerkId: CLERK_ID, email: "owner@example.com" },
    });
  });

  it("never stores an unverified address", async () => {
    mocks.currentUser.mockResolvedValue({
      emailAddresses: [address("someone-else@example.com", "unverified")],
    });
    await getOrCreateUser();
    expect(mocks.upsert.mock.calls[0][0].create).toEqual({
      clerkId: CLERK_ID,
      email: `${CLERK_ID}@unknown.local`,
    });
  });

  it("uses the placeholder when Clerk returns no profile", async () => {
    mocks.currentUser.mockResolvedValue(null);
    await getOrCreateUser();
    expect(mocks.upsert.mock.calls[0][0].create.email).toBe(
      `${CLERK_ID}@unknown.local`,
    );
  });

  it("relinks an existing row when the colliding address is verified", async () => {
    mocks.currentUser.mockResolvedValue({
      emailAddresses: [address("owner@example.com", "verified")],
    });
    mocks.upsert.mockRejectedValue(uniqueViolation());
    const relinked = { id: "cmfuser000000000000000002", clerkId: CLERK_ID };
    mocks.update.mockResolvedValue(relinked);

    await expect(getOrCreateUser()).resolves.toEqual(relinked);
    expect(mocks.update).toHaveBeenCalledTimes(1);
    expect(mocks.update.mock.calls[0][0]).toMatchObject({
      where: { email: "owner@example.com" },
      data: { clerkId: CLERK_ID },
    });
  });

  it("never relinks on an unverified address", async () => {
    mocks.currentUser.mockResolvedValue({
      emailAddresses: [address("owner@example.com", "unverified")],
    });
    mocks.upsert.mockRejectedValueOnce(uniqueViolation()).mockResolvedValue(ROW);

    await expect(getOrCreateUser()).resolves.toEqual(ROW);
    expect(mocks.update).not.toHaveBeenCalled();
    expect(mocks.upsert).toHaveBeenCalledTimes(2);
    for (const [args] of mocks.upsert.mock.calls) {
      expect(args.create.email).toBe(`${CLERK_ID}@unknown.local`);
    }
  });

  it("rethrows database errors that are not unique violations", async () => {
    mocks.currentUser.mockResolvedValue({
      emailAddresses: [address("owner@example.com", "verified")],
    });
    const boom = new Error("connection refused");
    mocks.upsert.mockRejectedValue(boom);
    await expect(getOrCreateUser()).rejects.toBe(boom);
    expect(mocks.update).not.toHaveBeenCalled();
  });
});
