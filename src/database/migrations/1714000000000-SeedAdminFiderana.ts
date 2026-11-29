import { MigrationInterface, QueryRunner } from "typeorm";
import bcrypt from "bcrypt";

interface RoleRow {
  id_role: string;
}

interface EmployeeRow {
  id_employee: string;
}

interface UserRow {
  id_user: string;
}

const DEFAULT_PASSWORD = "Password123!";

const ADMIN_DATA = {
  username: "fiderana.admin",
  name: "Fiderana",
  lastname: "Tahinjanahary",
  email: "tahinjanaharyfiderananiavo@gmail.com",
  phone: "034 00 000 00",
  role: "Admin",
};

export class SeedAdminFiderana1714000000000 implements MigrationInterface {
  name = "SeedAdminFiderana1714000000000";

  public async up(queryRunner: QueryRunner): Promise<void> {
    const passwordHash = await bcrypt.hash(DEFAULT_PASSWORD, 10);

    // 1. Find or create employee
    const employeeRows = (await queryRunner.query(
      `SELECT id_employee FROM employees WHERE email_contact = $1`,
      [ADMIN_DATA.email],
    )) as EmployeeRow[];

    let employeeId: string;
    const existingEmployee = employeeRows[0];
    if (!existingEmployee) {
      const insertedEmployees = (await queryRunner.query(
        `INSERT INTO employees (name, lastname, email_contact, phone_number, active_status)
         VALUES ($1, $2, $3, $4, 1)
         RETURNING id_employee`,
        [ADMIN_DATA.name, ADMIN_DATA.lastname, ADMIN_DATA.email, ADMIN_DATA.phone],
      )) as EmployeeRow[];
      const firstEmployee = insertedEmployees[0];
      if (!firstEmployee) throw new Error("Failed to insert admin employee");
      employeeId = firstEmployee.id_employee;
    } else {
      employeeId = existingEmployee.id_employee;
    }

    // 2. Find or create user account
    const userRows = (await queryRunner.query(
      `SELECT id_user FROM users WHERE username = $1 OR id_employee = $2`,
      [ADMIN_DATA.username, employeeId],
    )) as UserRow[];

    let userId: string;
    const existingUser = userRows[0];
    if (!existingUser) {
      const insertedUsers = (await queryRunner.query(
        `INSERT INTO users (username, password_hash, active_status, created_date, activated_at, activated_from, id_employee)
         VALUES ($1, $2, 1, NOW(), NOW(), NOW(), $3)
         RETURNING id_user`,
        [ADMIN_DATA.username, passwordHash, employeeId],
      )) as UserRow[];
      const firstUser = insertedUsers[0];
      if (!firstUser) throw new Error("Failed to insert admin user");
      userId = firstUser.id_user;
    } else {
      userId = existingUser.id_user;
      await queryRunner.query(
        `UPDATE users SET password_hash = $1, active_status = 1 WHERE id_user = $2`,
        [passwordHash, userId],
      );
    }

    // 3. Link user to Admin role
    const roleRows = (await queryRunner.query(
      `SELECT id_role FROM role WHERE label = $1`,
      [ADMIN_DATA.role],
    )) as RoleRow[];

    const adminRole = roleRows[0];
    if (adminRole) {
      await queryRunner.query(
        `INSERT INTO user_role (id_user, id_role)
         SELECT $1, $2
         WHERE NOT EXISTS (
           SELECT 1 FROM user_role WHERE id_user = $1 AND id_role = $2
         )`,
        [userId, adminRole.id_role],
      );
    }
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    const userRows = (await queryRunner.query(
      `SELECT id_user, id_employee FROM users WHERE username = $1`,
      [ADMIN_DATA.username],
    )) as { id_user: string; id_employee?: string }[];

    const user = userRows[0];
    if (user) {
      await queryRunner.query(`DELETE FROM user_role WHERE id_user = $1`, [user.id_user]);
      await queryRunner.query(`DELETE FROM users WHERE id_user = $1`, [user.id_user]);
      if (user.id_employee) {
        await queryRunner.query(`DELETE FROM employees WHERE id_employee = $1`, [user.id_employee]);
      }
    }
  }
}
