import { Sequelize, DataTypes, Model } from "sequelize";
import fs from "node:fs";
import path from "node:path";
import "dotenv/config";

const boolEnv = (
  value: string | undefined,
  fallback = false
): boolean => {
  if (value === undefined || value === null || value === "") {
    return fallback;
  }

  return ["1", "true", "yes", "on"].includes(
    String(value).toLowerCase()
  );
};

const databaseUrl = process.env.DATABASE_URL || process.env.DB;
const dialect = (process.env.DB_DIALECT || "").toLowerCase();

const isMySqlUrl =
  databaseUrl?.startsWith("mysql://") ||
  databaseUrl?.startsWith("mysql2://");

const isTiDb =
  databaseUrl?.includes("tidbcloud.com") ||
  process.env.DB_HOST?.includes("tidbcloud.com") ||
  process.env.DB_HOST?.includes("tidb");

const caPath =
  process.env.DB_CA_PATH ||
  (process.env.NODE_ENV === "production"
    ? "/etc/secrets/isrgrootx1.pem"
    : path.join(
      process.cwd(),
      "secrete_files",
      "isrgrootx1.pem"
    ));

const getSslOptions = () => {
  if (!fs.existsSync(caPath)) {
    throw new Error(`Certificat CA introuvable : ${caPath}`);
  }

  console.log(`Certificat CA trouvé : ${caPath}`);

  return {
    ssl: {
      ca: fs.readFileSync(caPath),
      rejectUnauthorized: true,
    },
  };
};

const getDbConfig = () => {
  // Connexion TiDB/MySQL avec DATABASE_URL
  if (databaseUrl && isMySqlUrl) {
    return {
      dialect: "mysql" as const,
      logging: boolEnv(process.env.DB_LOGGING),

      // SSL obligatoire pour TiDB Cloud
      ...(isTiDb
        ? {
          dialectOptions: getSslOptions(),
        }
        : {}),
    };
  }

  // Connexion MySQL avec variables séparées
  if (dialect === "mysql" || process.env.DB_HOST) {
    return {
      dialect: "mysql" as const,
      host: process.env.DB_HOST || "127.0.0.1",

      // TiDB Cloud utilise le port 4000
      port: Number(
        process.env.DB_PORT || (isTiDb ? 4000 : 3306)
      ),

      database:
        process.env.DB_DATABASE ||
        process.env.DB_NAME ||
        "bc_automatique",

      username:
        process.env.DB_USERNAME ||
        process.env.DB_USER ||
        "root",

      password: process.env.DB_PASSWORD || "",

      logging: boolEnv(process.env.DB_LOGGING),

      dialectOptions: isTiDb
        ? getSslOptions()
        : {
          charset: "utf8mb4",
        },

      define: {
        charset: "utf8mb4",
        collate: "utf8mb4_unicode_ci",
      },
    };
  }

  // SQLite local
  return {
    dialect: "sqlite" as const,
    storage:
      process.env.SQLITE_PATH ||
      path.join(process.cwd(), "database.sqlite"),
    logging: boolEnv(process.env.DB_LOGGING),
  };
};

const config = getDbConfig() as any;

const sequelize = databaseUrl && isMySqlUrl
  ? new Sequelize(databaseUrl, config)
  : new Sequelize(config);

// --- Models ---

export class Currency extends Model {
  public id!: number;
  public code!: string;
  public symbol!: string | null;
  public name!: string | null;
  public is_active!: boolean;
  public is_default!: boolean;
  public readonly createdAt!: Date;
  public readonly updatedAt!: Date;
}

Currency.init({
  id: { type: DataTypes.INTEGER, autoIncrement: true, primaryKey: true },
  code: { type: DataTypes.STRING(10), allowNull: false, unique: true },
  symbol: { type: DataTypes.STRING(10) },
  name: { type: DataTypes.STRING(80) },
  is_active: { type: DataTypes.BOOLEAN, defaultValue: true },
  is_default: { type: DataTypes.BOOLEAN, defaultValue: false },
}, {
  sequelize,
  modelName: 'currency',
  indexes: [{ unique: true, fields: ['code'] }],
});

export class Supplier extends Model {
  public id!: number;
  public name!: string;
  public code!: string;
  public email!: string | null;
  public phone!: string | null;
  public address!: string | null;
  public country!: string | null;
  public readonly createdAt!: Date;
}

Supplier.init({
  id: { type: DataTypes.INTEGER, autoIncrement: true, primaryKey: true },
  name: { type: DataTypes.STRING, allowNull: false },
  code: { type: DataTypes.STRING(50), unique: true, allowNull: false },
  email: { type: DataTypes.STRING },
  phone: { type: DataTypes.STRING },
  address: { type: DataTypes.TEXT },
  country: { type: DataTypes.STRING },
}, { sequelize, modelName: 'supplier' });

export class PurchaseOrder extends Model {
  public id!: number;
  public po_number!: string | null;
  public supplier_id!: number;
  public sheet_name!: string;
  public status!: 'draft' | 'reserved' | 'generated' | 'failed' | 'pending_validation' | 'validated' | 'refused';
  public total!: number;
  public currency!: string;
  public pdf_path!: string | null;
  public source_file_path!: string | null;
  public created_by!: string | null;
  public po_supplier_name!: string | null;
  public po_supplier_address_line1!: string | null;
  public po_supplier_address_line2!: string | null;
  public po_supplier_country!: string | null;
  public po_contact_name!: string | null;
  public po_contact_email!: string | null;
  public of_no!: string | null;
  public client_name!: string | null;
  public delivery_date!: string | null;
  public payment_terms!: string | null;
  public surcharge!: number | null;
  public validation_text!: string | null;
  public approver_name!: string | null;
  public readonly createdAt!: Date;
  public readonly updatedAt!: Date;
}

PurchaseOrder.init({
  id: { type: DataTypes.INTEGER, autoIncrement: true, primaryKey: true },
  po_number: { type: DataTypes.STRING(50), unique: true },
  supplier_id: { type: DataTypes.INTEGER, allowNull: false },
  sheet_name: { type: DataTypes.STRING, allowNull: false },
  status: {
    type: DataTypes.ENUM('draft', 'reserved', 'generated', 'failed', 'pending_validation', 'validated', 'refused'),
    defaultValue: 'draft'
  },
  total: { type: DataTypes.FLOAT, defaultValue: 0 },
  currency: { type: DataTypes.STRING(10), defaultValue: process.env.DEFAULT_CURRENCY || 'EUR' },
  pdf_path: { type: DataTypes.STRING },
  source_file_path: { type: DataTypes.STRING },
  created_by: { type: DataTypes.STRING },
  po_supplier_name: { type: DataTypes.STRING },
  po_supplier_address_line1: { type: DataTypes.STRING },
  po_supplier_address_line2: { type: DataTypes.STRING },
  po_supplier_country: { type: DataTypes.STRING },
  po_contact_name: { type: DataTypes.STRING },
  po_contact_email: { type: DataTypes.STRING },
  of_no: { type: DataTypes.STRING },
  client_name: { type: DataTypes.STRING },
  delivery_date: { type: DataTypes.STRING },
  payment_terms: { type: DataTypes.TEXT },
  surcharge: { type: DataTypes.FLOAT, defaultValue: 0 },
  validation_text: { type: DataTypes.STRING },
  approver_name: { type: DataTypes.STRING },
}, { sequelize, modelName: 'purchase_order' });

export class Article extends Model {
  public id!: number;
  public po_id!: number;
  public line_no!: number;
  public code_item!: string | null;
  public description!: string | null;
  public unit!: string | null;
  public color!: string | null;
  public color_code!: string | null;
  public qty!: number;
  public unit_price!: number;
  public total_price!: number;
  public currency!: string | null;
  public comment!: string | null;
  public a_commander_ff_value!: string | null;
}

Article.init({
  id: { type: DataTypes.INTEGER, autoIncrement: true, primaryKey: true },
  po_id: { type: DataTypes.INTEGER, allowNull: false },
  line_no: { type: DataTypes.INTEGER },
  code_item: { type: DataTypes.STRING },
  description: { type: DataTypes.TEXT },
  unit: { type: DataTypes.STRING },
  color: { type: DataTypes.STRING },
  color_code: { type: DataTypes.STRING },
  qty: { type: DataTypes.FLOAT, defaultValue: 0 },
  unit_price: { type: DataTypes.FLOAT, defaultValue: 0 },
  total_price: { type: DataTypes.FLOAT, defaultValue: 0 },
  currency: { type: DataTypes.STRING(10), defaultValue: process.env.DEFAULT_CURRENCY || 'EUR' },
  comment: { type: DataTypes.TEXT },
  a_commander_ff_value: { type: DataTypes.STRING },
}, { sequelize, modelName: 'article' });

export class POSequence extends Model {
  public id!: number;
  public supplier_id!: number;
  public year!: number;
  public last_sequence!: number;
}

POSequence.init({
  id: { type: DataTypes.INTEGER, autoIncrement: true, primaryKey: true },
  supplier_id: { type: DataTypes.INTEGER, allowNull: false },
  year: { type: DataTypes.INTEGER, allowNull: false },
  last_sequence: { type: DataTypes.INTEGER, defaultValue: 0 },
}, {
  sequelize,
  modelName: 'po_sequence',
  indexes: [{ unique: true, fields: ['supplier_id', 'year'] }]
});

export class AuditLog extends Model {
  public id!: number;
  public action!: string;
  public po_id!: number | null;
  public po_number!: string | null;
  public user!: string | null;
  public details!: string | null;
  public readonly createdAt!: Date;
}

AuditLog.init({
  id: { type: DataTypes.INTEGER, autoIncrement: true, primaryKey: true },
  action: { type: DataTypes.STRING, allowNull: false },
  po_id: { type: DataTypes.INTEGER },
  po_number: { type: DataTypes.STRING },
  user: { type: DataTypes.STRING },
  details: { type: DataTypes.TEXT },
}, { sequelize, modelName: 'audit_log' });

export class ImportJob extends Model {
  public id!: number;
  public filename!: string;
  public uploader!: string | null;
  public status!: 'processing' | 'completed' | 'failed';
  public preview_data!: string | null;
  public error!: string | null;
  public readonly createdAt!: Date;
}

ImportJob.init({
  id: { type: DataTypes.INTEGER, autoIncrement: true, primaryKey: true },
  filename: { type: DataTypes.STRING, allowNull: false },
  uploader: { type: DataTypes.STRING },
  status: { type: DataTypes.STRING, defaultValue: 'processing' },
  preview_data: { type: DataTypes.TEXT },
  error: { type: DataTypes.TEXT },
}, { sequelize, modelName: 'import_job' });

// --- Associations ---

PurchaseOrder.belongsTo(Supplier, { foreignKey: 'supplier_id', as: 'supplier' });
Supplier.hasMany(PurchaseOrder, { foreignKey: 'supplier_id', as: 'purchase_orders' });

Article.belongsTo(PurchaseOrder, { foreignKey: 'po_id', as: 'purchase_order' });
PurchaseOrder.hasMany(Article, { foreignKey: 'po_id', as: 'articles' });

export { sequelize };
