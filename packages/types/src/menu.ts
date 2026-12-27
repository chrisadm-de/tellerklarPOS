import { z } from "zod";

export const spiceLevelSchema = z.enum(["NONE", "MILD", "MEDIUM", "HOT", "EXTRA_HOT"]);

export const menuCategorySchema = z.object({
  name: z.string().min(1),
  sortOrder: z.number().int().default(0),
  isActive: z.boolean().default(true),
  showOnWebsite: z.boolean().default(true),
});
export type MenuCategoryDto = z.infer<typeof menuCategorySchema>;

export const modifierSchema = z.object({
  // Present when editing an existing option, so it is updated in place (past orders keep pointing at it).
  id: z.string().optional(),
  name: z.string().trim().min(1).max(80),
  priceAdjustment: z.coerce.number().default(0),
  taxRatePercent: z.coerce.number().optional(),
  kitchenNote: z.string().optional(),
  isDefault: z.boolean().default(false),
  sortOrder: z.number().int().default(0),
});
export type ModifierDto = z.infer<typeof modifierSchema>;

export const modifierGroupSchema = z.object({
  name: z.string().min(1),
  minSelect: z.number().int().min(0).default(0),
  maxSelect: z.number().int().min(1).default(1),
  isRequired: z.boolean().default(false),
  modifiers: z.array(modifierSchema).default([]),
});
export type ModifierGroupDto = z.infer<typeof modifierGroupSchema>;

export const menuItemSchema = z.object({
  categoryId: z.string(),
  stationId: z.string().optional(),
  name: z.string().min(1),
  sku: z.string().optional(),
  description: z.string().optional(),
  imageUrl: z.string().nullable().optional(),
  price: z.coerce.number().nonnegative(),
  // Set to enable the Half / Full / Custom portion picker; `price` is the full portion.
  halfPrice: z.number().nonnegative().nullable().optional(),
  taxRatePercent: z.coerce.number().min(0).max(100).default(0),
  costPrice: z.coerce.number().nonnegative().optional(),
  prepTimeMinutes: z.number().int().nonnegative().optional(),
  calories: z.number().int().nonnegative().optional(),
  isVeg: z.boolean().default(true),
  isVegan: z.boolean().default(false),
  isJain: z.boolean().default(false),
  isHalal: z.boolean().default(false),
  isGlutenFree: z.boolean().default(false),
  spiceLevel: spiceLevelSchema.default("NONE"),
  allergens: z.array(z.string()).default([]),
  availableFrom: z.string().regex(/^\d{2}:\d{2}$/).optional(),
  availableTo: z.string().regex(/^\d{2}:\d{2}$/).optional(),
  barcode: z.string().optional(),
  isActive: z.boolean().default(true),
  modifierGroupIds: z.array(z.string()).default([]),
});
export type MenuItemDto = z.infer<typeof menuItemSchema>;

// PATCH schemas. Deliberately written out field-by-field instead of
// `.partial()` on the create schemas: `.partial()` still applies a field's
// `.default()` when the key is absent, so PATCHing only the name of a modifier
// group would reset minSelect/maxSelect/isRequired and — worse — replace the
// whole option list with `[]`. `.strict()` rejects unknown keys, so a body
// carrying `branchId` (or any other column Prisma would happily write) is a
// 400 instead of a cross-tenant row move.
export const menuCategoryUpdateSchema = z
  .object({
    name: z.string().min(1).optional(),
    sortOrder: z.number().int().optional(),
    isActive: z.boolean().optional(),
    showOnWebsite: z.boolean().optional(),
  })
  .strict();
export type MenuCategoryUpdateDto = z.infer<typeof menuCategoryUpdateSchema>;

export const modifierUpdateSchema = z.object({
  id: z.string().optional(),
  name: z.string().trim().min(1).max(80).optional(),
  priceAdjustment: z.coerce.number().optional(),
  taxRatePercent: z.coerce.number().optional(),
  kitchenNote: z.string().optional(),
  isDefault: z.boolean().optional(),
  sortOrder: z.number().int().optional(),
});
export type ModifierUpdateDto = z.infer<typeof modifierUpdateSchema>;

export const modifierGroupUpdateSchema = z
  .object({
    name: z.string().min(1).optional(),
    minSelect: z.number().int().min(0).optional(),
    maxSelect: z.number().int().min(1).optional(),
    isRequired: z.boolean().optional(),
    // A partial edit must not touch the options at all; only an explicit
    // `modifiers` array replaces them (see updateModifierGroup).
    modifiers: z.array(modifierUpdateSchema).optional(),
  })
  .strict();
export type ModifierGroupUpdateDto = z.infer<typeof modifierGroupUpdateSchema>;

export const menuItemUpdateSchema = z
  .object({
    categoryId: z.string().optional(),
    stationId: z.string().nullable().optional(),
    name: z.string().min(1).optional(),
    sku: z.string().nullable().optional(),
    description: z.string().nullable().optional(),
    imageUrl: z.string().nullable().optional(),
    price: z.coerce.number().nonnegative().optional(),
    halfPrice: z.number().nonnegative().nullable().optional(),
    taxRatePercent: z.coerce.number().min(0).max(100).optional(),
    costPrice: z.coerce.number().nonnegative().nullable().optional(),
    prepTimeMinutes: z.number().int().nonnegative().nullable().optional(),
    calories: z.number().int().nonnegative().nullable().optional(),
    isVeg: z.boolean().optional(),
    isVegan: z.boolean().optional(),
    isJain: z.boolean().optional(),
    isHalal: z.boolean().optional(),
    isGlutenFree: z.boolean().optional(),
    spiceLevel: spiceLevelSchema.optional(),
    allergens: z.array(z.string()).optional(),
    availableFrom: z.string().regex(/^\d{2}:\d{2}$/).nullable().optional(),
    availableTo: z.string().regex(/^\d{2}:\d{2}$/).nullable().optional(),
    barcode: z.string().nullable().optional(),
    isActive: z.boolean().optional(),
    modifierGroupIds: z.array(z.string()).optional(),
    // Accepted and deliberately ignored: a menu editor can submit the item as
    // it had cached it while the kitchen is paused, and only the pause endpoint
    // may change the pause. Rejecting the field would fail a legitimate save
    // with a 400; honouring it would let a stale copy resume a live pause.
    pausedUntil: z.unknown().optional(),
  })
  .strict();
export type MenuItemUpdateDto = z.infer<typeof menuItemUpdateSchema>;

export const menuItemPauseSchema = z.union([
  z.strictObject({ minutes: z.number().int().min(1).max(1440) }),
  z.strictObject({ localTime: z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/) }),
  z.strictObject({ resume: z.literal(true) }),
]);
export type MenuItemPauseDto = z.infer<typeof menuItemPauseSchema>;
