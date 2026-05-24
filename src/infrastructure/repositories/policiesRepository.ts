import {
  and,
  eq,
  isNull,
  or,
  type AnyColumn,
  type SQL,
} from "drizzle-orm";
import type { Database } from "../db/client.js";
import { globalPolicies } from "../db/schema.js";
import type {
  Channel,
  Decision,
  GlobalPolicy,
  NotificationType,
  Region,
} from "../../domain/types.js";

export interface PoliciesRepository {
  list(): Promise<GlobalPolicy[]>;
  findMatching(
    type: NotificationType,
    channel: Channel,
    region: Region,
  ): Promise<GlobalPolicy[]>;
  create(input: Omit<GlobalPolicy, "id">): Promise<GlobalPolicy>;
}

export function createPoliciesRepository(db: Database): PoliciesRepository {
  const mapRow = (r: typeof globalPolicies.$inferSelect): GlobalPolicy => ({
    id: r.id,
    notificationType: (r.notificationType as NotificationType | null) ?? null,
    channel: (r.channel as Channel | null) ?? null,
    region: (r.region as Region | null) ?? null,
    action: r.action as Decision,
    description: r.description,
  });

  return {
    async list() {
      const rows = await db.select().from(globalPolicies);
      return rows.map(mapRow);
    },

    /**
     * A policy matches when each non-null column equals the request value.
     * NULL acts as a wildcard ("any"). Returned in deterministic order so the
     * evaluator can deny-first.
     */
    async findMatching(type, channel, region) {
      const wildcardOrEq = (col: AnyColumn, value: string): SQL =>
        or(isNull(col), eq(col, value)) as SQL;

      const rows = await db
        .select()
        .from(globalPolicies)
        .where(
          and(
            wildcardOrEq(globalPolicies.notificationType, type),
            wildcardOrEq(globalPolicies.channel, channel),
            wildcardOrEq(globalPolicies.region, region),
          ),
        );
      return rows.map(mapRow);
    },

    async create(input) {
      const [row] = await db
        .insert(globalPolicies)
        .values({
          notificationType: input.notificationType,
          channel: input.channel,
          region: input.region,
          action: input.action,
          description: input.description,
        })
        .returning();
      if (!row) throw new Error("Failed to insert global policy");
      return mapRow(row);
    },
  };
}
