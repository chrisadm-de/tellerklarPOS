import type { SessionUser } from '@tellerklar-restaurant/types';
import { McpToolsBuilder } from './mcp-tools.builder';

const actor = {
  restaurantId: 'restaurant-1',
  permissions: ['menu.manage'],
} as unknown as SessionUser;

/**
 * Both menu-item creation tools share one rule: the rate must be fiscalisable
 * for the branch's market, and an omitted rate falls back to that market's
 * standard rate rather than a hardcoded 0 (which silently under-collects VAT).
 */

describe('create_menu_item tax rate', () => {
  const access = { assertAccess: jest.fn().mockResolvedValue(undefined) };

  const build = (branch: { taxRegime: string; country: string } | null) => {
    const created: Record<string, unknown>[] = [];
    const prisma = {
      branch: { findUnique: jest.fn().mockResolvedValue(branch) },
      $transaction: jest.fn(),
    };
    const menu = {
      createItem: jest
        .fn()
        .mockImplementation(
          (branchId: string, dto: Record<string, unknown>) => {
            created.push(dto);
            return { id: 'item-1', name: String(dto.name), branchId };
          },
        ),
    };
    const builder = new McpToolsBuilder(
      prisma as never,
      access as never,
      {} as never,
      {} as never,
      {} as never,
      menu as never,
      {} as never,
      {} as never,
      {} as never,
      {} as never,
      {} as never,
      {} as never,
      {} as never,
      {} as never,
    );
    return { builder, created };
  };

  const baseArgs = {
    branchId: 'b1',
    categoryId: 'cat-1',
    name: 'Schnitzel',
    price: 14.9,
  };

  beforeEach(() => jest.clearAllMocks());

  it('defaults to the branch regime preset rate instead of 0', async () => {
    const { builder, created } = build({ taxRegime: 'EU_VAT', country: 'DE' });
    const result = await builder.execute(actor, 'create_menu_item', baseArgs);
    expect(result.isError).toBeUndefined();
    expect(created).toHaveLength(1);
    expect(created[0].taxRatePercent).toBe(7);
  });

  it('rejects a rate that is not fiscalisable for the branch', async () => {
    const { builder, created } = build({ taxRegime: 'EU_VAT', country: 'DE' });
    const result = await builder.execute(actor, 'create_menu_item', {
      ...baseArgs,
      taxRatePercent: 5,
    });
    expect(result.isError).toBe(true);
    const first = result.content[0];
    expect(first.type).toBe('text');
    expect(first.type === 'text' ? first.text : '').toMatch(
      /Tax rate 5% is not a valid rate/,
    );
    expect(created).toHaveLength(0);
  });

  it('honours an explicit valid rate', async () => {
    const { builder, created } = build({ taxRegime: 'EU_VAT', country: 'DE' });
    const result = await builder.execute(actor, 'create_menu_item', {
      ...baseArgs,
      taxRatePercent: 19,
    });
    expect(result.isError).toBeUndefined();
    expect(created).toHaveLength(1);
    expect(created[0].taxRatePercent).toBe(19);
  });
});

describe('create_menu_item_with_recipe tax rate', () => {
  const access = { assertAccess: jest.fn().mockResolvedValue(undefined) };

  const build = (branch: { taxRegime: string; country: string } | null) => {
    const created: Record<string, unknown>[] = [];
    const tx = {
      menuCategory: {
        findFirst: jest.fn().mockResolvedValue({ id: 'cat-1' }),
        create: jest.fn(),
      },
      menuItem: {
        findFirst: jest.fn().mockResolvedValue(null),
        create: jest
          .fn()
          .mockImplementation((args: { data: Record<string, unknown> }) => {
            created.push(args.data);
            return { id: 'item-1', name: String(args.data.name) };
          }),
        update: jest.fn(),
      },
      ingredient: {
        findMany: jest.fn().mockResolvedValue([]),
        create: jest.fn(),
      },
      recipeIngredient: {
        findUnique: jest.fn(),
        create: jest.fn(),
        update: jest.fn(),
      },
    };
    const prisma = {
      branch: { findUnique: jest.fn().mockResolvedValue(branch) },
      $transaction: jest
        .fn()
        .mockImplementation((fn: (client: unknown) => unknown) => fn(tx)),
    };
    const builder = new McpToolsBuilder(
      prisma as never,
      access as never,
      {} as never,
      {} as never,
      {} as never,
      {} as never,
      {} as never,
      {} as never,
      {} as never,
      {} as never,
      {} as never,
      {} as never,
      {} as never,
      {} as never,
    );
    return { builder, created, tx };
  };

  beforeEach(() => jest.clearAllMocks());

  it('defaults to the branch regime preset rate instead of a hardcoded 5', async () => {
    const { builder, created } = build({ taxRegime: 'EU_VAT', country: 'DE' });
    const result = await builder.execute(
      actor,
      'create_menu_item_with_recipe',
      {
        branchId: 'b1',
        name: 'Schnitzel',
      },
    );
    expect(result.isError).toBeUndefined();
    expect(created).toHaveLength(1);
    expect(created[0].taxRatePercent).toBe(7);
  });

  it('rejects a rate that is not fiscalisable for the branch', async () => {
    const { builder, created } = build({ taxRegime: 'EU_VAT', country: 'DE' });
    const result = await builder.execute(
      actor,
      'create_menu_item_with_recipe',
      {
        branchId: 'b1',
        name: 'Schnitzel',
        taxRatePercent: 5,
      },
    );
    expect(result.isError).toBe(true);
    const first = result.content[0];
    expect(first.type).toBe('text');
    expect(first.type === 'text' ? first.text : '').toMatch(
      /Tax rate 5% is not a valid rate/,
    );
    expect(created).toHaveLength(0);
  });

  it('honours an explicit valid rate', async () => {
    const { builder, created } = build({ taxRegime: 'EU_VAT', country: 'DE' });
    const result = await builder.execute(
      actor,
      'create_menu_item_with_recipe',
      {
        branchId: 'b1',
        name: 'Takeaway',
        taxRatePercent: 19,
      },
    );
    expect(result.isError).toBeUndefined();
    expect(created[0].taxRatePercent).toBe(19);
  });

  it('leaves free-form regimes alone', async () => {
    const { builder, created } = build({
      taxRegime: 'INDIA_GST',
      country: 'IN',
    });
    const result = await builder.execute(
      actor,
      'create_menu_item_with_recipe',
      {
        branchId: 'b1',
        name: 'Thali',
        taxRatePercent: 12,
      },
    );
    expect(result.isError).toBeUndefined();
    expect(created[0].taxRatePercent).toBe(12);
  });
});
