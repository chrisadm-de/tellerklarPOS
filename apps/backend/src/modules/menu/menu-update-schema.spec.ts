import {
  menuCategoryUpdateSchema,
  menuItemUpdateSchema,
  modifierGroupUpdateSchema,
} from '@tellerklar-restaurant/types';

// Regression for the OWASP pass 2026-12-27 finding V4: three PATCH routes took
// `@Body() body: unknown` and the service spread it straight into
// prisma.*.update({ data }), so menu.manage could write branchId and move a row
// into another restaurant. These pin both halves of the fix.
describe('menu PATCH schemas', () => {
  describe('a body may not carry a column the client does not own', () => {
    it.each([
      [
        'category',
        menuCategoryUpdateSchema,
        { name: 'Starters', branchId: 'other-branch' },
      ],
      [
        'item',
        menuItemUpdateSchema,
        { name: 'Pizza', branchId: 'other-branch' },
      ],
      [
        'modifier group',
        modifierGroupUpdateSchema,
        { name: 'Size', branchId: 'other-branch' },
      ],
    ])('rejects branchId on %s', (_label, schema, body) => {
      expect(schema.safeParse(body).success).toBe(false);
    });

    it.each([
      ['category', menuCategoryUpdateSchema, { name: 'Starters', id: 'x' }],
      ['item', menuItemUpdateSchema, { name: 'Pizza', id: 'x' }],
      ['modifier group', modifierGroupUpdateSchema, { name: 'Size', id: 'x' }],
    ])('rejects an unknown key on %s', (_label, schema, body) => {
      expect(schema.safeParse(body).success).toBe(false);
    });
  });

  // `.partial()` on the create schemas would have applied each field's
  // .default() for an absent key: patching only the name of a modifier group
  // reset minSelect/maxSelect/isRequired and replaced the options with [].
  // Explicit optional() fields are what make a partial edit safe.
  describe('a partial edit leaves every absent field alone', () => {
    it('parses a name-only category edit to just the name', () => {
      expect(menuCategoryUpdateSchema.parse({ name: 'Starters' })).toEqual({
        name: 'Starters',
      });
    });

    it('parses a name-only item edit to just the name', () => {
      expect(menuItemUpdateSchema.parse({ name: 'Pizza' })).toEqual({
        name: 'Pizza',
      });
    });

    it('parses a name-only modifier group edit without touching the options', () => {
      const parsed = modifierGroupUpdateSchema.parse({ name: 'Size' });
      expect(parsed).toEqual({ name: 'Size' });
      expect(parsed).not.toHaveProperty('modifiers');
      expect(parsed).not.toHaveProperty('minSelect');
      expect(parsed).not.toHaveProperty('maxSelect');
      expect(parsed).not.toHaveProperty('isRequired');
    });
  });

  describe('the fields the menu editor actually sends still pass', () => {
    it('accepts the item payload from edit-item-dialog', () => {
      const body = {
        modifierGroupIds: ['g1'],
        name: 'Pizza',
        categoryId: 'c1',
        stationId: undefined,
        price: 9.5,
        halfPrice: null,
        taxRatePercent: 19,
        isVeg: true,
        imageUrl: null,
      };
      expect(menuItemUpdateSchema.safeParse(body).success).toBe(true);
    });

    it('accepts the modifier group payload from item-options-editor', () => {
      const body = {
        name: 'Size',
        isRequired: true,
        minSelect: 1,
        maxSelect: 1,
        modifiers: [
          { name: 'Small', priceAdjustment: 0, isDefault: true, sortOrder: 0 },
        ],
      };
      expect(modifierGroupUpdateSchema.safeParse(body).success).toBe(true);
    });

    it('accepts a category edit with showOnWebsite only', () => {
      expect(
        menuCategoryUpdateSchema.safeParse({
          name: 'Drinks',
          showOnWebsite: false,
        }).success,
      ).toBe(true);
    });
  });
});

// Found by CI on 2026-12-27 after the first version of these schemas shipped:
// `strict()` rejected a PATCH that carried `pausedUntil`, and
// `menu-pause.e2e-spec.ts` covers exactly that — a menu editor submitting an
// older cached copy of the item while the kitchen is paused. Rejecting the
// field fails a legitimate save; honouring it would let a stale copy resume a
// live pause. The field is accepted and never written (the service drops it),
// so the pause can only be changed through /items/:id/pause.
describe('a stale editor copy may carry the pause, and it changes nothing', () => {
  it('accepts pausedUntil in an item PATCH', () => {
    expect(
      menuItemUpdateSchema.safeParse({
        description: 'Fresh',
        pausedUntil: null,
      }).success,
    ).toBe(true);
    expect(
      menuItemUpdateSchema.safeParse({
        description: 'Fresh',
        pausedUntil: '2026-12-27T19:30:00.000Z',
      }).success,
    ).toBe(true);
  });

  // Still strict about everything else: accepting one known field must not
  // reopen the hole the schema was added for.
  it('still rejects branchId alongside pausedUntil', () => {
    expect(
      menuItemUpdateSchema.safeParse({
        pausedUntil: null,
        branchId: 'other-branch',
      }).success,
    ).toBe(false);
  });
});
