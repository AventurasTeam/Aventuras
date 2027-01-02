use tauri::Manager;
use tauri_plugin_sql::{Migration, MigrationKind};

mod avt_import;
mod backup;
#[cfg(test)]
mod branch_views;
#[cfg(test)]
mod comfy_workflow_paths;
mod db;
mod db_tx;
mod image_profiles;
mod migration_patch;
#[cfg(test)]
mod reasoning_effort;
#[cfg(test)]
mod schema_indexes;
mod sync;
#[cfg(test)]
mod table_rename_migration;
#[cfg(test)]
mod test_db;
mod time_anchors;
#[cfg(test)]
mod world_state_delta_migration;
#[cfg(test)]
mod world_state_marks_migration;

use backup::{
    backup_database, embedded_image_extension, export_images_zip, export_single_image,
    export_story_avt, restore_database,
};
use sync::commands::{
    start_sync_server, stop_sync_server, sync_request, sync_respond, take_received_items,
};

#[tauri::command]
fn is_ios() -> bool {
    cfg!(target_os = "ios")
}

/// Every migration, in order. The plugin runs the pending ones at startup, before any frontend code.
pub(crate) fn migrations() -> Vec<Migration> {
    vec![
        Migration {
            version: 1,
            description: "create_initial_tables",
            sql: include_str!("../migrations/001_initial.sql"),
            kind: MigrationKind::Up,
        },
        Migration {
            version: 2,
            description: "add_chapters_checkpoints_mode",
            sql: include_str!("../migrations/002_chapters_checkpoints.sql"),
            kind: MigrationKind::Up,
        },
        Migration {
            version: 3,
            description: "add_entries_lorebook",
            sql: include_str!("../migrations/003_entries.sql"),
            kind: MigrationKind::Up,
        },
        Migration {
            version: 4,
            description: "add_entry_lore_blacklist",
            sql: include_str!("../migrations/004_entry_lore_blacklist.sql"),
            kind: MigrationKind::Up,
        },
        Migration {
            version: 5,
            description: "add_story_beats_resolved_at",
            sql: include_str!("../migrations/005_story_beats_resolved_at.sql"),
            kind: MigrationKind::Up,
        },
        Migration {
            version: 6,
            description: "add_story_retry_state",
            sql: include_str!("../migrations/006_story_retry_state.sql"),
            kind: MigrationKind::Up,
        },
        Migration {
            version: 7,
            description: "add_story_style_review_state",
            sql: include_str!("../migrations/007_story_style_review_state.sql"),
            kind: MigrationKind::Up,
        },
        Migration {
            version: 8,
            description: "add_story_time_tracker",
            sql: include_str!("../migrations/008_story_time_tracker.sql"),
            kind: MigrationKind::Up,
        },
        Migration {
            version: 9,
            description: "add_checkpoint_time_tracker",
            sql: include_str!("../migrations/009_checkpoint_time_tracker.sql"),
            kind: MigrationKind::Up,
        },
        Migration {
            version: 10,
            description: "add_chapter_time_fields",
            sql: include_str!("../migrations/010_chapter_time_fields.sql"),
            kind: MigrationKind::Up,
        },
        Migration {
            version: 11,
            description: "add_image_generation",
            sql: include_str!("../migrations/011_image_generation.sql"),
            kind: MigrationKind::Up,
        },
        Migration {
            version: 12,
            description: "add_character_portraits",
            sql: include_str!("../migrations/012_character_portraits.sql"),
            kind: MigrationKind::Up,
        },
        Migration {
            version: 13,
            description: "add_branches",
            sql: include_str!("../migrations/013_branches.sql"),
            kind: MigrationKind::Up,
        },
        Migration {
            version: 14,
            description: "fix_branch_fk",
            sql: include_str!("../migrations/014_fix_branch_fk.sql"),
            kind: MigrationKind::Up,
        },
        Migration {
            version: 15,
            description: "branch_world_state",
            sql: include_str!("../migrations/015_branch_world_state.sql"),
            kind: MigrationKind::Up,
        },
        Migration {
            version: 16,
            description: "character_vault",
            sql: include_str!("../migrations/016_character_vault.sql"),
            kind: MigrationKind::Up,
        },
        Migration {
            version: 17,
            description: "lorebook_vault",
            sql: include_str!("../migrations/017_lorebook_vault.sql"),
            kind: MigrationKind::Up,
        },
        Migration {
            version: 18,
            description: "scenario_vault",
            sql: include_str!("../migrations/018_scenario_vault.sql"),
            kind: MigrationKind::Up,
        },
        Migration {
            version: 19,
            description: "entry_reasoning",
            sql: include_str!("../migrations/019_entry_reasoning.sql"),
            kind: MigrationKind::Up,
        },
        Migration {
            version: 20,
            description: "migrate_legacy_prompts",
            sql: include_str!("../migrations/020_migrate_legacy_prompts.sql"),
            kind: MigrationKind::Up,
        },
        Migration {
            version: 21,
            description: "translation",
            sql: include_str!("../migrations/021_translation.sql"),
            kind: MigrationKind::Up,
        },
        Migration {
            version: 22,
            description: "vault_tags",
            sql: include_str!("../migrations/022_vault_tags.sql"),
            kind: MigrationKind::Up,
        },
        Migration {
            version: 23,
            description: "simplify_character_vault",
            sql: include_str!("../migrations/023_simplify_character_vault.sql"),
            kind: MigrationKind::Up,
        },
        Migration {
            version: 24,
            description: "story_bg_image",
            sql: include_str!("../migrations/024_background_images.sql"),
            kind: MigrationKind::Up,
        },
        Migration {
            version: 25,
            description: "world_state_deltas",
            sql: include_str!("../migrations/025_world_state_deltas.sql"),
            kind: MigrationKind::Up,
        },
        Migration {
            version: 26,
            description: "cow_branches",
            sql: include_str!("../migrations/026_cow_branches.sql"),
            kind: MigrationKind::Up,
        },
        Migration {
            version: 27,
            description: "entry_suggested_actions",
            sql: include_str!("../migrations/027_entry_suggested_actions.sql"),
            kind: MigrationKind::Up,
        },
        Migration {
            version: 28,
            description: "cow_tombstones",
            sql: include_str!("../migrations/028_cow_tombstones.sql"),
            kind: MigrationKind::Up,
        },
        Migration {
            version: 29,
            description: "branch_entity_snapshots",
            sql: include_str!("../migrations/029_branch_entity_snapshots.sql"),
            kind: MigrationKind::Up,
        },
        Migration {
            version: 30,
            description: "preset_packs",
            sql: include_str!("../migrations/030_preset_packs.sql"),
            kind: MigrationKind::Up,
        },
        Migration {
            version: 31,
            description: "pack_variable_extensions",
            sql: include_str!("../migrations/031_pack_variable_extensions.sql"),
            kind: MigrationKind::Up,
        },
        Migration {
            version: 32,
            description: "runtime_variables",
            sql: include_str!("../migrations/032_runtime_variables.sql"),
            kind: MigrationKind::Up,
        },
        Migration {
            version: 33,
            description: "vault_assistant_conversations",
            sql: include_str!("../migrations/033_vault_assistant_conversations.sql"),
            kind: MigrationKind::Up,
        },
        Migration {
            version: 34,
            description: "model_health_cache",
            sql: include_str!("../migrations/034_model_health_cache.sql"),
            kind: MigrationKind::Up,
        },
        Migration {
            version: 35,
            description: "entry_versions",
            sql: include_str!("../migrations/035_entry_versions.sql"),
            kind: MigrationKind::Up,
        },
        Migration {
            version: 36,
            description: "pack_template_baseline",
            sql: include_str!("../migrations/036_pack_template_baseline.sql"),
            kind: MigrationKind::Up,
        },
        Migration {
            version: 37,
            description: "kept_separate",
            sql: include_str!("../migrations/037_kept_separate.sql"),
            kind: MigrationKind::Up,
        },
        Migration {
            version: 38,
            description: "time_anchors",
            sql: include_str!("../migrations/038_time_anchors.sql"),
            kind: MigrationKind::Up,
        },
        Migration {
            version: 39,
            description: "scenario_starting_time",
            sql: include_str!("../migrations/039_scenario_starting_time.sql"),
            kind: MigrationKind::Up,
        },
        Migration {
            version: 40,
            description: "world_state_changes",
            sql: include_str!("../migrations/040_world_state_changes.sql"),
            kind: MigrationKind::Up,
        },
        Migration {
            version: 41,
            description: "retire_world_state_delta",
            sql: include_str!("../migrations/041_retire_world_state_delta.sql"),
            kind: MigrationKind::Up,
        },
        Migration {
            version: 42,
            description: "image_profiles",
            sql: include_str!("../migrations/042_image_profiles.sql"),
            kind: MigrationKind::Up,
        },
        Migration {
            version: 43,
            description: "reasoning_effort",
            sql: include_str!("../migrations/043_reasoning_effort.sql"),
            kind: MigrationKind::Up,
        },
        Migration {
            version: 44,
            description: "explanation_fold_keys",
            sql: include_str!("../migrations/044_explanation_fold_keys.sql"),
            kind: MigrationKind::Up,
        },
        Migration {
            version: 45,
            description: "sync_identity",
            sql: include_str!("../migrations/045_sync_identity.sql"),
            kind: MigrationKind::Up,
        },
        Migration {
            version: 46,
            description: "comfy_workflow_paths",
            sql: include_str!("../migrations/046_comfy_workflow_paths.sql"),
            kind: MigrationKind::Up,
        },
        Migration {
            version: 47,
            description: "embedded_images_in_progress_index",
            sql: include_str!("../migrations/047_embedded_images_in_progress_index.sql"),
            kind: MigrationKind::Up,
        },
        Migration {
            version: 48,
            description: "hold_sync_suspend",
            sql: include_str!("../migrations/048_hold_sync_suspend.sql"),
            kind: MigrationKind::Up,
        },
        Migration {
            version: 49,
            description: "style_reviews",
            sql: include_str!("../migrations/049_style_reviews.sql"),
            kind: MigrationKind::Up,
        },
        Migration {
            version: 50,
            description: "prefix_table_names",
            sql: include_str!("../migrations/050_prefix_table_names.sql"),
            kind: MigrationKind::Up,
        },
        Migration {
            version: 51,
            description: "rework_indexes_and_triggers",
            sql: include_str!("../migrations/051_rework_indexes_and_triggers.sql"),
            kind: MigrationKind::Up,
        },
        Migration {
            version: 52,
            description: "branch_views",
            sql: include_str!("../migrations/052_branch_views.sql"),
            kind: MigrationKind::Up,
        },
    ]
}

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    #[expect(deprecated, reason = "aws-lc-rs would be a second TLS provider")]
    let _ = rustls::crypto::ring::default_provider().install_default();

    #[cfg_attr(not(all(debug_assertions, feature = "devtools")), allow(unused_mut))]
    let mut builder = tauri::Builder::default();

    #[cfg(all(debug_assertions, feature = "devtools"))]
    // only enable instrumentation in development builds
    {
        builder = builder.plugin(tauri_plugin_devtools::init());
    }

    builder
        .manage(sync::SyncState::default())
        .plugin(tauri_plugin_opener::init())
        .plugin(
            tauri_plugin_sql::Builder::default()
                .add_migrations("sqlite:aventura.db", migrations())
                .build(),
        )
        .setup(|app| {
            let db_path = app
                .path()
                .app_config_dir()
                .expect("failed to get app config dir")
                .join("aventura.db");

            if db_path.try_exists().expect("failed to check db path") {
                tauri::async_runtime::block_on(migration_patch::apply_checksum_patch(&db_path));
                // ADR(automatic-writes-dont-count): released by DatabaseService.init once the
                // plugin has migrated. Counting is only wrong for this run, so a failure is not fatal.
                if let Err(e) =
                    tauri::async_runtime::block_on(sync::device::suspend_for_migrations(&db_path))
                {
                    eprintln!("[sync] could not hold sync_suspend for migrations: {e}");
                }
            }

            // The HTTP plugin's cookie jar is off; drop the file an older build left behind.
            if let Ok(dir) = app.path().app_cache_dir() {
                let _ = std::fs::remove_file(dir.join(".cookies"));
            }

            #[cfg(desktop)]
            app.handle()
                .plugin(tauri_plugin_updater::Builder::new().build())?;

            // The product name, so a dev build's window can't be mistaken for the real app's.
            #[cfg(desktop)]
            if let Some(window) = app.get_webview_window("main") {
                window.set_title(&app.package_info().name)?;
            }

            Ok(())
        })
        .plugin(tauri_plugin_fs::init())
        .plugin(tauri_plugin_dialog::init())
        .plugin(tauri_plugin_process::init())
        .plugin(tauri_plugin_http::init())
        .plugin(tauri_plugin_notification::init())
        .plugin(tauri_plugin_generation::init())
        .invoke_handler(tauri::generate_handler![
            start_sync_server,
            stop_sync_server,
            take_received_items,
            sync_request,
            sync_respond,
            is_ios,
            backup_database,
            restore_database,
            embedded_image_extension,
            export_images_zip,
            export_single_image,
            export_story_avt,
            avt_import::avt_read_light,
            avt_import::avt_import_images,
            db_tx::db_transaction,
        ])
        .run(tauri::generate_context!())
        .expect("error while running tauri application");
}
