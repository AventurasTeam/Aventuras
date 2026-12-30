//! The app's database for tests, opened and migrated by the SQL plugin as the app does it, but in
//! memory.

use sqlx::SqlitePool;
use tauri::Manager;
use tauri::test::{mock_builder, mock_context, noop_assets};
use tauri_plugin_sql::{DbInstances, DbPool};

/// A new database with the migrations up to and including `through`.
pub async fn migrated(through: i64) -> SqlitePool {
    load(&uuid::Uuid::new_v4().to_string(), through)
}

/// Runs the pending migrations on a database from `migrated`, up to and including `through`.
pub async fn migrate(pool: &SqlitePool, through: i64) {
    let options = pool.connect_options();
    let name = options.get_filename().file_name().unwrap();
    load(name.to_str().unwrap(), through);
}

/// Every load of the same name reaches the same database, for as long as a pool on it is open.
fn load(name: &str, through: i64) -> SqlitePool {
    // Not `sqlite::memory:`, which the plugin would turn into a path in the config directory.
    // `immutable` has no effect in memory, but makes sqlx open a `file:` URI. SQLite needs one to
    // share the database between the pool's connections.
    let url = format!("sqlite:{name}?mode=memory&immutable=true");
    let mut migrations = crate::migrations();
    migrations.retain(|migration| migration.version <= through);

    // The plugin blocks on its setup, which panics on a test's single-threaded runtime.
    std::thread::spawn(move || {
        let mut context = mock_context(noop_assets());
        let config = serde_json::json!({ "preload": [url] });
        context.config_mut().plugins.0.insert("sql".into(), config);
        let app = mock_builder()
            .plugin(
                tauri_plugin_sql::Builder::default()
                    .add_migrations(&url, migrations)
                    .build(),
            )
            .build(context)
            .unwrap();

        let instances = app.state::<DbInstances>();
        let pools = instances.0.blocking_read();
        let DbPool::Sqlite(pool) = &pools[&url];
        pool.clone()
    })
    .join()
    .unwrap()
}
