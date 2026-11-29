import { MigrationInterface, QueryRunner } from "typeorm";

interface IdRow {
  id: string;
}

interface IngredientDef {
  label: string;
  quantity: number;
}

interface DishPlan {
  label: string;
  category?: string;
  price?: number;
  ingredients: IngredientDef[];
}

const DISH_PLANS: DishPlan[] = [
  {
    label: "Sauce Burger Maison",
    ingredients: [
      { label: "Tomates fraîches", quantity: 0.05 },
      { label: "Oignons", quantity: 0.03 },
      { label: "Huile de cuisson", quantity: 0.02 },
    ],
  },
  {
    label: "Portion de Frites Maison",
    category: "Burgers Maison & Snacks",
    price: 5000,
    ingredients: [
      { label: "Pommes de terre", quantity: 0.25 },
      { label: "Huile de cuisson", quantity: 0.05 },
    ],
  },
  {
    label: "Burger Maison",
    category: "Burgers Maison & Snacks",
    price: 15000,
    ingredients: [
      { label: "Pain à burger", quantity: 1 },
      { label: "Steak haché de zébu", quantity: 0.15 },
      { label: "Fromage cheddar", quantity: 0.03 },
      { label: "Tomates fraîches", quantity: 0.03 },
      { label: "Sauce Burger Maison", quantity: 1 },
    ],
  },
  {
    label: "Burger Maison & Frites",
    category: "Burgers Maison & Snacks",
    price: 20000,
    ingredients: [
      { label: "Burger Maison", quantity: 1 },
      { label: "Portion de Frites Maison", quantity: 1 },
    ],
  },
];

async function findId(runner: QueryRunner, sql: string, params: string[]): Promise<string> {
  const rows = (await runner.query(sql, params)) as IdRow[];
  const row = rows[0];
  if (!row) throw new Error(`Reference not found: ${params.join(", ")}`);
  return row.id;
}

async function ensureItem(runner: QueryRunner, label: string): Promise<string> {
  await runner.query(
    `INSERT INTO items (label, is_produced, quantity, minimum_stock_level, reorder_quantity, is_perishable, status, id_product_type, id_unit, weighted_average_cost)
     VALUES ($1, true, 20, 5, 10, true, 1,
       COALESCE((SELECT id_product_type FROM item_type WHERE label = 'Plat cuisiné & Production' LIMIT 1), (SELECT id_product_type FROM item_type LIMIT 1)),
       COALESCE((SELECT id_unit FROM unit_of_measure WHERE symbol = 'portion' LIMIT 1), (SELECT id_unit FROM unit_of_measure LIMIT 1)), 0)
     ON CONFLICT (label) DO UPDATE SET is_produced = true`,
    [label],
  );
  return findId(runner, `SELECT id_item AS id FROM items WHERE label = $1`, [label]);
}

async function ensureRecipe(runner: QueryRunner, dishId: string): Promise<string> {
  const existing = (await runner.query(
    `SELECT id_recipe AS id FROM recipes WHERE id_item = $1 AND version = 1`,
    [dishId],
  )) as IdRow[];

  if (existing[0]) return existing[0].id;

  const rows = (await runner.query(
    `INSERT INTO recipes (yield_quantity, id_item, version, is_active)
     VALUES (1, $1, 1, true)
     RETURNING id_recipe AS id`,
    [dishId],
  )) as IdRow[];
  const row = rows[0];
  if (!row) throw new Error(`Failed to create recipe for dish ${dishId}`);
  return row.id;
}

async function syncDetails(runner: QueryRunner, recipeId: string, ingredients: IngredientDef[]): Promise<void> {
  await runner.query(`DELETE FROM recipe_details WHERE id_recipe = $1`, [recipeId]);

  for (const ing of ingredients) {
    const ingId = await findId(runner, `SELECT id_item AS id FROM items WHERE label = $1`, [ing.label]);
    await runner.query(
      `INSERT INTO recipe_details (quantity, id_ingredient, id_recipe)
       VALUES ($1, $2, $3)`,
      [ing.quantity, ingId, recipeId],
    );
  }
}

async function updateCost(runner: QueryRunner, recipeId: string, dishId: string): Promise<void> {
  await runner.query(
    `UPDATE recipes SET recipe_cost = (
       SELECT COALESCE(SUM(rd.quantity * i.weighted_average_cost), 0)
       FROM recipe_details rd JOIN items i ON i.id_item = rd.id_ingredient
       WHERE rd.id_recipe = $1) / yield_quantity
     WHERE id_recipe = $1`,
    [recipeId],
  );
  await runner.query(
    `UPDATE items SET weighted_average_cost = (SELECT recipe_cost FROM recipes WHERE id_recipe = $1)
     WHERE id_item = $2`,
    [recipeId, dishId],
  );
}

async function syncMenu(runner: QueryRunner, dishId: string, plan: DishPlan): Promise<void> {
  if (!plan.price || !plan.category) return;

  const existing = (await runner.query(
    `SELECT id_menu AS id FROM menu_items WHERE id_item = $1`,
    [dishId],
  )) as IdRow[];

  const costQuery = `(SELECT recipe_cost FROM recipes WHERE id_item = $1::uuid AND version = 1 LIMIT 1)`;
  const catQuery = `COALESCE(
    (SELECT id_category FROM menu_categories WHERE label = $3 LIMIT 1),
    (SELECT id_category FROM menu_categories WHERE label ILIKE '%' || $3 || '%' LIMIT 1),
    (SELECT id_category FROM menu_categories LIMIT 1)
  )`;

  if (existing[0]) {
    await runner.query(
      `UPDATE menu_items SET sale_price = $2, unit_cost = ${costQuery} WHERE id_item = $1`,
      [dishId, plan.price],
    );
  } else {
    await runner.query(
      `INSERT INTO menu_items (id_item, sale_price, unit_cost, id_category)
       VALUES ($1, $2, ${costQuery}, ${catQuery})`,
      [dishId, plan.price, plan.category],
    );
  }
}

export class SeedSubRecipeBurger1715000000000 implements MigrationInterface {
  name = "SeedSubRecipeBurger1715000000000";

  public async up(queryRunner: QueryRunner): Promise<void> {
    for (const plan of DISH_PLANS) {
      const dishId = await ensureItem(queryRunner, plan.label);
      const recipeId = await ensureRecipe(queryRunner, dishId);
      await syncDetails(queryRunner, recipeId, plan.ingredients);
      await updateCost(queryRunner, recipeId, dishId);
      await syncMenu(queryRunner, dishId, plan);
    }
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    const labels = ["Sauce Burger Maison", "Portion de Frites Maison", "Burger Maison"];
    for (const label of labels) {
      const rows = (await queryRunner.query(
        `SELECT id_item AS id FROM items WHERE label = $1`,
        [label],
      )) as IdRow[];
      const row = rows[0];
      if (row) {
        await queryRunner.query(`DELETE FROM menu_items WHERE id_item = $1`, [row.id]);
        await queryRunner.query(`DELETE FROM recipes WHERE id_item = $1`, [row.id]);
        await queryRunner.query(`DELETE FROM items WHERE id_item = $1`, [row.id]);
      }
    }
  }
}
