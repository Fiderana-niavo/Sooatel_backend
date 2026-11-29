import { MigrationInterface, QueryRunner } from "typeorm";

interface IdRow {
  id: string;
}

interface SuppliedItemRow {
  id: string;
  label: string;
  price: string;
}

const ORDER_REF = "ACH-EN-ATTENTE-01";

export class SeedPendingSupplierPurchase1716000000000 implements MigrationInterface {
  public async up(queryRunner: QueryRunner): Promise<void> {
    // 1. Check if the purchase order already exists
    const existing = (await queryRunner.query(
      `SELECT id_purchase AS id FROM purchases WHERE ref = $1`,
      [ORDER_REF],
    )) as IdRow[];

    if (existing.length > 0) {
      console.log(`Purchase order ${ORDER_REF} already exists, skipping.`);
      return;
    }

    // 2. Find supplier (prefer Grossiste Tana Distribution, fallback to any supplier)
    const supplierRows = (await queryRunner.query(
      `SELECT id_supplier AS id FROM supplier 
       WHERE name ILIKE '%Grossiste Tana%' OR name ILIKE '%Tana Distribution%'
       LIMIT 1`,
    )) as IdRow[];

    let supplierId = supplierRows[0]?.id;
    if (!supplierId) {
      const anySupplier = (await queryRunner.query(
        `SELECT id_supplier AS id FROM supplier LIMIT 1`,
      )) as IdRow[];
      supplierId = anySupplier[0]?.id;
    }

    if (!supplierId) {
      console.warn("⚠️ No supplier found in database. Cannot create purchase order.");
      return;
    }

    // 3. Find purchaser employee (prefer admin/manager, fallback to first employee)
    const purchaserRows = (await queryRunner.query(
      `SELECT e.id_employee AS id FROM employees e
       JOIN users u ON u.id_employee = e.id_employee
       WHERE u.username ILIKE '%admin%' OR e.email_contact ILIKE '%admin%'
       LIMIT 1`,
    )) as IdRow[];

    let purchaserId = purchaserRows[0]?.id;
    if (!purchaserId) {
      const anyEmployee = (await queryRunner.query(
        `SELECT id_employee AS id FROM employees LIMIT 1`,
      )) as IdRow[];
      purchaserId = anyEmployee[0]?.id;
    }

    if (!purchaserId) {
      console.warn("⚠️ No employee found in database. Cannot create purchase order.");
      return;
    }

    // 4. Find supplied items linked to this supplier or existing supplied items
    let itemRows = (await queryRunner.query(
      `SELECT si.id_supplied_item AS id, i.label, 
              COALESCE(sp.actual_price, i.weighted_average_cost, 5000) AS price
       FROM supplied_items si
       JOIN supplier_products sp ON sp.id_supplier_product = si.id_supplier_product
       JOIN items i ON i.id_item = si.id_item
       WHERE sp.id_supplier = $1
       LIMIT 5`,
      [supplierId],
    )) as SuppliedItemRow[];

    // Fallback if supplier products are not linked
    if (itemRows.length === 0) {
      itemRows = (await queryRunner.query(
        `SELECT si.id_supplied_item AS id, i.label, 
                COALESCE(i.weighted_average_cost, 5000) AS price
         FROM supplied_items si
         JOIN items i ON i.id_item = si.id_item
         LIMIT 5`,
      )) as SuppliedItemRow[];
    }

    if (itemRows.length === 0) {
      console.warn("⚠️ No supplied items found in database. Cannot create purchase details.");
      return;
    }

    // 5. Calculate total order amount
    const orderLines = itemRows.map((item, index) => {
      const qty = (index + 1) * 10; // 10, 20, 30, 40, 50
      const unitCost = Number(item.price) > 0 ? Number(item.price) : 5000;
      const lineTotal = qty * unitCost;
      return {
        idSuppliedItem: item.id,
        quantity: qty,
        unitPrice: unitCost,
        totalAmount: lineTotal,
      };
    });

    const orderTotal = orderLines.reduce((acc, curr) => acc + curr.totalAmount, 0);

    // 6. Insert Purchase with status = 6 (CREATED / Non livré) and lifecycle_status = 0 (CONFIRMÉ)
    const insertedPurchases = (await queryRunner.query(
      `INSERT INTO purchases (ref, purchase_date, total_amount, balance_due, status, lifecycle_status, id_supplier, id_purchaser)
       VALUES ($1, CURRENT_DATE, $2, $2, 6, 0, $3, $4)
       RETURNING id_purchase AS id`,
      [ORDER_REF, orderTotal, supplierId, purchaserId],
    )) as IdRow[];

    const purchaseId = insertedPurchases[0]?.id;
    if (!purchaseId) {
      throw new Error("Failed to insert pending purchase order");
    }

    // 7. Insert Purchase Details
    for (const line of orderLines) {
      await queryRunner.query(
        `INSERT INTO purchase_details (id_purchase, id_supplied_item, quantity, unit_price, total_amount)
         VALUES ($1, $2, $3, $4, $5)`,
        [purchaseId, line.idSuppliedItem, line.quantity, line.unitPrice, line.totalAmount],
      );
    }

    console.log(`✅ Commande fournisseur créée avec succès : ${ORDER_REF} (Montant: ${orderTotal} Ar, Statut: Non livré)`);
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      `DELETE FROM purchase_details 
       WHERE id_purchase IN (SELECT id_purchase FROM purchases WHERE ref = $1)`,
      [ORDER_REF],
    );

    await queryRunner.query(
      `DELETE FROM purchase_delivery 
       WHERE id_purchase IN (SELECT id_purchase FROM purchases WHERE ref = $1)`,
      [ORDER_REF],
    );

    await queryRunner.query(
      `DELETE FROM purchases WHERE ref = $1`,
      [ORDER_REF],
    );
  }
}
