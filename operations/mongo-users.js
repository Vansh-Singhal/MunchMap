// Gives every service its own login, limited to its own database. Safe to run again, also to change passwords.
const { env } = process;
const admin = connect(`mongodb://admin:${encodeURIComponent(env.MONGO_ROOT_PASSWORD)}@mongo-db:27017/admin`);

const saveUser = (database, user, password, role, roleDatabase = database) => {
  if (!password) throw new Error(`No password for ${user}`);
  const target = admin.getSiblingDB(database);
  const settings = { pwd: password, roles: [{ role, db: roleDatabase }] };
  if (target.getUser(user)) target.updateUser(user, settings);
  else target.createUser({ user, ...settings });
};

for (const name of ["user", "vendor", "menu", "order", "payment", "notification"]) {
  saveUser(`${name}db`, `${name}-service`, env[`${name.toUpperCase()}_DB_PASSWORD`], "readWrite");
}
saveUser("admin", "backup", env.BACKUP_DB_PASSWORD, "backup");
print("Database logins are up to date");
