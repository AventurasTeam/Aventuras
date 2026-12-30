-- Reworks the indexes, and names them and the triggers after their tables. SQLite can't rename either,
-- so each one is dropped and created again.
--
-- An index starts with `ix_`, or `ux_` if it's unique, with an `f` in front if it's filtered.
--
-- `branch` indexes start with `branch_id`, so that deleting a branch can use them to find its rows.
-- They need `story_id` too, because `branch_id` is NULL on the main branch of every story.
--
-- `story` indexes are for deleting a story, and for loading all of its branches, as sync and export do.
-- A table only has one if no other index starts with `story_id`.
--
-- idx_embedded_images_in_progress and idx_checkpoints_created stay as they are. Rebuilding one reads
-- through the pictures or snapshots in its table.

-- `current_branch` is new: deleting a branch looks for stories that are on it.
DROP INDEX idx_stories_pack;
CREATE INDEX ix_stories_pack ON stories(pack_id);
CREATE INDEX fix_stories_current_branch ON stories(current_branch_id)
    WHERE current_branch_id IS NOT NULL;

-- `story` is gone: `position` starts with the same column.
DROP INDEX idx_story_entries_story;
DROP INDEX idx_story_entries_position;
DROP INDEX idx_story_entries_branch;
CREATE INDEX ix_story_entries_position ON story_entries(story_id, position);
CREATE INDEX ix_story_entries_branch ON story_entries(branch_id, story_id, position);

DROP INDEX idx_characters_story;
DROP INDEX idx_characters_branch;
CREATE INDEX ix_story_characters_story ON story_characters(story_id);
CREATE INDEX ix_story_characters_branch ON story_characters(branch_id, story_id);

DROP INDEX idx_locations_story;
DROP INDEX idx_locations_branch;
CREATE INDEX ix_story_locations_story ON story_locations(story_id);
CREATE INDEX ix_story_locations_branch ON story_locations(branch_id, story_id);

DROP INDEX idx_items_story;
DROP INDEX idx_items_branch;
CREATE INDEX ix_story_items_story ON story_items(story_id);
CREATE INDEX ix_story_items_branch ON story_items(branch_id, story_id);

DROP INDEX idx_story_beats_story;
DROP INDEX idx_story_beats_branch;
CREATE INDEX ix_story_beats_story ON story_beats(story_id);
CREATE INDEX ix_story_beats_branch ON story_beats(branch_id, story_id);

-- `story` is gone: `type` and `name` start with the same column.
DROP INDEX idx_entries_story;
DROP INDEX idx_entries_type;
DROP INDEX idx_entries_name;
DROP INDEX idx_entries_branch;
CREATE INDEX ix_story_lorebook_entries_type ON story_lorebook_entries(story_id, type);
CREATE INDEX ix_story_lorebook_entries_name ON story_lorebook_entries(story_id, name);
CREATE INDEX ix_story_lorebook_entries_branch ON story_lorebook_entries(branch_id, story_id);

-- `story` is gone: `number` starts with the same column. `start_entry` and `end_entry` are new:
-- deleting an entry looks for chapters that start or end on it.
DROP INDEX idx_chapters_story;
DROP INDEX idx_chapters_number;
DROP INDEX idx_chapters_branch;
CREATE INDEX ix_story_chapters_number ON story_chapters(story_id, number);
CREATE INDEX ix_story_chapters_branch ON story_chapters(branch_id, story_id);
CREATE INDEX ix_story_chapters_start_entry ON story_chapters(start_entry_id);
CREATE INDEX ix_story_chapters_end_entry ON story_chapters(end_entry_id);

-- `checkpoint` is new: deleting a checkpoint looks for branches made from it.
DROP INDEX idx_branches_story;
DROP INDEX idx_branches_parent;
CREATE INDEX ix_story_branches_story ON story_branches(story_id);
CREATE INDEX ix_story_branches_parent ON story_branches(parent_branch_id);
CREATE INDEX fix_story_branches_checkpoint ON story_branches(checkpoint_id)
    WHERE checkpoint_id IS NOT NULL;

-- `story` is gone: idx_checkpoints_created starts with the same column.
DROP INDEX idx_checkpoints_story;

-- `story` is new, now that the other two start with something else.
DROP INDEX idx_backgrounds_branch;
DROP INDEX idx_backgrounds_checkpoint;
CREATE INDEX ix_story_backgrounds_story ON story_backgrounds(story_id);
CREATE INDEX ix_story_backgrounds_branch ON story_backgrounds(branch_id, story_id);
CREATE INDEX ix_story_backgrounds_checkpoint ON story_backgrounds(checkpoint_id, story_id);

DROP INDEX idx_embedded_images_entry;
DROP INDEX idx_embedded_images_story;
CREATE INDEX ix_story_entry_images_entry ON story_entry_images(entry_id);
CREATE INDEX ix_story_entry_images_story ON story_entry_images(story_id);

DROP INDEX idx_time_anchors_story;
CREATE INDEX ix_story_time_anchors_story ON story_time_anchors(story_id);

DROP INDEX idx_style_reviews_story;
CREATE INDEX ix_story_style_reviews_story ON story_style_reviews(story_id);

-- Gone: the primary key starts with the same columns.
DROP INDEX idx_kept_separate_story;

DROP INDEX idx_wsc_entry;
DROP INDEX idx_wsc_story_branch;
DROP INDEX idx_wsc_story_seq;
DROP INDEX idx_wsc_marks;
CREATE INDEX ix_story_world_state_changes_entry ON story_world_state_changes(entry_id, seq);
CREATE INDEX ix_story_world_state_changes_branch
    ON story_world_state_changes(branch_id, story_id, seq);
CREATE INDEX ix_story_world_state_changes_story_seq ON story_world_state_changes(story_id, seq);
CREATE INDEX fix_story_world_state_changes_marks
    ON story_world_state_changes(story_id, branch_id, seq)
    WHERE kind = 'mark';

-- `story_branch` is gone: `position` starts with the same columns.
DROP INDEX idx_wss_story_branch;
DROP INDEX idx_wss_position;
DROP INDEX idx_wss_entry;
CREATE INDEX ix_story_world_state_snapshots_position
    ON story_world_state_snapshots(story_id, branch_id, entry_position);
CREATE INDEX ix_story_world_state_snapshots_entry ON story_world_state_snapshots(entry_id);

DROP INDEX idx_character_vault_name;
DROP INDEX idx_character_vault_favorite;
CREATE INDEX ix_vault_characters_name ON vault_characters(name);
CREATE INDEX ix_vault_characters_favorite ON vault_characters(favorite);

DROP INDEX idx_lorebook_vault_name;
DROP INDEX idx_lorebook_vault_favorite;
DROP INDEX idx_lorebook_vault_source;
CREATE INDEX ix_vault_lorebooks_name ON vault_lorebooks(name);
CREATE INDEX ix_vault_lorebooks_favorite ON vault_lorebooks(favorite);
CREATE INDEX ix_vault_lorebooks_source ON vault_lorebooks(source);

DROP INDEX idx_scenario_vault_name;
DROP INDEX idx_scenario_vault_favorite;
DROP INDEX idx_scenario_vault_source;
CREATE INDEX ix_vault_scenarios_name ON vault_scenarios(name);
CREATE INDEX ix_vault_scenarios_favorite ON vault_scenarios(favorite);
CREATE INDEX ix_vault_scenarios_source ON vault_scenarios(source);

DROP INDEX idx_vault_tags_type;
CREATE INDEX ix_vault_tags_type ON vault_tags(type);

-- Gone, here and in the next two: a UNIQUE constraint on each table starts with the same columns.
DROP INDEX idx_pack_templates_pack;

DROP INDEX idx_pack_variables_pack;

DROP INDEX idx_pack_runtime_variables_pack;
DROP INDEX idx_pack_runtime_variables_entity;

DROP INDEX idx_sync_device_self;
CREATE UNIQUE INDEX fux_sync_device_self ON sync_device(is_self) WHERE is_self = 1;

-- Triggers. Only their names change.

DROP TRIGGER sync_edit_character_vault;
CREATE TRIGGER sync_edit_vault_characters AFTER UPDATE OF name, description, traits, visual_descriptors, portrait, tags, metadata ON vault_characters
WHEN NOT EXISTS (SELECT 1 FROM sync_suspend)
BEGIN
  INSERT INTO sync_vector (sync_id, device_id, counter)
  SELECT i.sync_id, d.device_id, 1
  FROM sync_identity i, sync_device d
  WHERE i.entity_type = 'character' AND i.local_id = NEW.id AND d.is_self = 1
  ON CONFLICT (sync_id, device_id) DO UPDATE SET counter = counter + 1;
END;

DROP TRIGGER sync_delete_character_vault;
CREATE TRIGGER sync_delete_vault_characters AFTER DELETE ON vault_characters
BEGIN
  DELETE FROM sync_vector WHERE sync_id IN
    (SELECT sync_id FROM sync_identity WHERE entity_type = 'character' AND local_id = OLD.id);
  DELETE FROM sync_identity WHERE entity_type = 'character' AND local_id = OLD.id;
END;

DROP TRIGGER sync_edit_lorebook_vault;
CREATE TRIGGER sync_edit_vault_lorebooks AFTER UPDATE OF name, description, entries, tags, metadata ON vault_lorebooks
WHEN NOT EXISTS (SELECT 1 FROM sync_suspend)
BEGIN
  INSERT INTO sync_vector (sync_id, device_id, counter)
  SELECT i.sync_id, d.device_id, 1
  FROM sync_identity i, sync_device d
  WHERE i.entity_type = 'lorebook' AND i.local_id = NEW.id AND d.is_self = 1
  ON CONFLICT (sync_id, device_id) DO UPDATE SET counter = counter + 1;
END;

DROP TRIGGER sync_delete_lorebook_vault;
CREATE TRIGGER sync_delete_vault_lorebooks AFTER DELETE ON vault_lorebooks
BEGIN
  DELETE FROM sync_vector WHERE sync_id IN
    (SELECT sync_id FROM sync_identity WHERE entity_type = 'lorebook' AND local_id = OLD.id);
  DELETE FROM sync_identity WHERE entity_type = 'lorebook' AND local_id = OLD.id;
END;

DROP TRIGGER sync_edit_scenario_vault;
CREATE TRIGGER sync_edit_vault_scenarios AFTER UPDATE OF name, description, setting_seed, npcs, primary_character_name, first_message, alternate_greetings, tags, metadata, starting_time ON vault_scenarios
WHEN NOT EXISTS (SELECT 1 FROM sync_suspend)
BEGIN
  INSERT INTO sync_vector (sync_id, device_id, counter)
  SELECT i.sync_id, d.device_id, 1
  FROM sync_identity i, sync_device d
  WHERE i.entity_type = 'scenario' AND i.local_id = NEW.id AND d.is_self = 1
  ON CONFLICT (sync_id, device_id) DO UPDATE SET counter = counter + 1;
END;

DROP TRIGGER sync_delete_scenario_vault;
CREATE TRIGGER sync_delete_vault_scenarios AFTER DELETE ON vault_scenarios
BEGIN
  DELETE FROM sync_vector WHERE sync_id IN
    (SELECT sync_id FROM sync_identity WHERE entity_type = 'scenario' AND local_id = OLD.id);
  DELETE FROM sync_identity WHERE entity_type = 'scenario' AND local_id = OLD.id;
END;

DROP TRIGGER sync_edit_preset_packs;
CREATE TRIGGER sync_edit_packs AFTER UPDATE OF name, description, author ON packs
WHEN NOT EXISTS (SELECT 1 FROM sync_suspend)
BEGIN
  INSERT INTO sync_vector (sync_id, device_id, counter)
  SELECT i.sync_id, d.device_id, 1
  FROM sync_identity i, sync_device d
  WHERE i.entity_type = 'pack' AND i.local_id = NEW.id AND d.is_self = 1
  ON CONFLICT (sync_id, device_id) DO UPDATE SET counter = counter + 1;
END;

DROP TRIGGER sync_delete_preset_packs;
CREATE TRIGGER sync_delete_packs AFTER DELETE ON packs
BEGIN
  DELETE FROM sync_vector WHERE sync_id IN
    (SELECT sync_id FROM sync_identity WHERE entity_type = 'pack' AND local_id = OLD.id);
  DELETE FROM sync_identity WHERE entity_type = 'pack' AND local_id = OLD.id;
END;

DROP TRIGGER sync_edit_characters_ins;
CREATE TRIGGER sync_edit_story_characters_ins AFTER INSERT ON story_characters
WHEN NOT EXISTS (SELECT 1 FROM sync_suspend)
BEGIN
  UPDATE stories SET updated_at = CAST(unixepoch('subsec') * 1000 AS INTEGER) WHERE id = NEW.story_id;
  INSERT INTO sync_vector (sync_id, device_id, counter)
  SELECT i.sync_id, d.device_id, 1
  FROM sync_identity i, sync_device d
  WHERE i.entity_type = 'story' AND i.local_id = NEW.story_id AND d.is_self = 1
  ON CONFLICT (sync_id, device_id) DO UPDATE SET counter = counter + 1;
END;

DROP TRIGGER sync_edit_characters_upd;
CREATE TRIGGER sync_edit_story_characters_upd AFTER UPDATE ON story_characters
WHEN NOT EXISTS (SELECT 1 FROM sync_suspend)
BEGIN
  UPDATE stories SET updated_at = CAST(unixepoch('subsec') * 1000 AS INTEGER) WHERE id = NEW.story_id;
  INSERT INTO sync_vector (sync_id, device_id, counter)
  SELECT i.sync_id, d.device_id, 1
  FROM sync_identity i, sync_device d
  WHERE i.entity_type = 'story' AND i.local_id = NEW.story_id AND d.is_self = 1
  ON CONFLICT (sync_id, device_id) DO UPDATE SET counter = counter + 1;
END;

DROP TRIGGER sync_edit_characters_del;
CREATE TRIGGER sync_edit_story_characters_del AFTER DELETE ON story_characters
WHEN NOT EXISTS (SELECT 1 FROM sync_suspend)
BEGIN
  UPDATE stories SET updated_at = CAST(unixepoch('subsec') * 1000 AS INTEGER) WHERE id = OLD.story_id;
  INSERT INTO sync_vector (sync_id, device_id, counter)
  SELECT i.sync_id, d.device_id, 1
  FROM sync_identity i, sync_device d
  WHERE i.entity_type = 'story' AND i.local_id = OLD.story_id AND d.is_self = 1
  ON CONFLICT (sync_id, device_id) DO UPDATE SET counter = counter + 1;
END;

DROP TRIGGER sync_edit_locations_ins;
CREATE TRIGGER sync_edit_story_locations_ins AFTER INSERT ON story_locations
WHEN NOT EXISTS (SELECT 1 FROM sync_suspend)
BEGIN
  UPDATE stories SET updated_at = CAST(unixepoch('subsec') * 1000 AS INTEGER) WHERE id = NEW.story_id;
  INSERT INTO sync_vector (sync_id, device_id, counter)
  SELECT i.sync_id, d.device_id, 1
  FROM sync_identity i, sync_device d
  WHERE i.entity_type = 'story' AND i.local_id = NEW.story_id AND d.is_self = 1
  ON CONFLICT (sync_id, device_id) DO UPDATE SET counter = counter + 1;
END;

DROP TRIGGER sync_edit_locations_upd;
CREATE TRIGGER sync_edit_story_locations_upd AFTER UPDATE ON story_locations
WHEN NOT EXISTS (SELECT 1 FROM sync_suspend)
BEGIN
  UPDATE stories SET updated_at = CAST(unixepoch('subsec') * 1000 AS INTEGER) WHERE id = NEW.story_id;
  INSERT INTO sync_vector (sync_id, device_id, counter)
  SELECT i.sync_id, d.device_id, 1
  FROM sync_identity i, sync_device d
  WHERE i.entity_type = 'story' AND i.local_id = NEW.story_id AND d.is_self = 1
  ON CONFLICT (sync_id, device_id) DO UPDATE SET counter = counter + 1;
END;

DROP TRIGGER sync_edit_locations_del;
CREATE TRIGGER sync_edit_story_locations_del AFTER DELETE ON story_locations
WHEN NOT EXISTS (SELECT 1 FROM sync_suspend)
BEGIN
  UPDATE stories SET updated_at = CAST(unixepoch('subsec') * 1000 AS INTEGER) WHERE id = OLD.story_id;
  INSERT INTO sync_vector (sync_id, device_id, counter)
  SELECT i.sync_id, d.device_id, 1
  FROM sync_identity i, sync_device d
  WHERE i.entity_type = 'story' AND i.local_id = OLD.story_id AND d.is_self = 1
  ON CONFLICT (sync_id, device_id) DO UPDATE SET counter = counter + 1;
END;

DROP TRIGGER sync_edit_items_ins;
CREATE TRIGGER sync_edit_story_items_ins AFTER INSERT ON story_items
WHEN NOT EXISTS (SELECT 1 FROM sync_suspend)
BEGIN
  UPDATE stories SET updated_at = CAST(unixepoch('subsec') * 1000 AS INTEGER) WHERE id = NEW.story_id;
  INSERT INTO sync_vector (sync_id, device_id, counter)
  SELECT i.sync_id, d.device_id, 1
  FROM sync_identity i, sync_device d
  WHERE i.entity_type = 'story' AND i.local_id = NEW.story_id AND d.is_self = 1
  ON CONFLICT (sync_id, device_id) DO UPDATE SET counter = counter + 1;
END;

DROP TRIGGER sync_edit_items_upd;
CREATE TRIGGER sync_edit_story_items_upd AFTER UPDATE ON story_items
WHEN NOT EXISTS (SELECT 1 FROM sync_suspend)
BEGIN
  UPDATE stories SET updated_at = CAST(unixepoch('subsec') * 1000 AS INTEGER) WHERE id = NEW.story_id;
  INSERT INTO sync_vector (sync_id, device_id, counter)
  SELECT i.sync_id, d.device_id, 1
  FROM sync_identity i, sync_device d
  WHERE i.entity_type = 'story' AND i.local_id = NEW.story_id AND d.is_self = 1
  ON CONFLICT (sync_id, device_id) DO UPDATE SET counter = counter + 1;
END;

DROP TRIGGER sync_edit_items_del;
CREATE TRIGGER sync_edit_story_items_del AFTER DELETE ON story_items
WHEN NOT EXISTS (SELECT 1 FROM sync_suspend)
BEGIN
  UPDATE stories SET updated_at = CAST(unixepoch('subsec') * 1000 AS INTEGER) WHERE id = OLD.story_id;
  INSERT INTO sync_vector (sync_id, device_id, counter)
  SELECT i.sync_id, d.device_id, 1
  FROM sync_identity i, sync_device d
  WHERE i.entity_type = 'story' AND i.local_id = OLD.story_id AND d.is_self = 1
  ON CONFLICT (sync_id, device_id) DO UPDATE SET counter = counter + 1;
END;

DROP TRIGGER sync_edit_entries_ins;
CREATE TRIGGER sync_edit_story_lorebook_entries_ins AFTER INSERT ON story_lorebook_entries
WHEN NOT EXISTS (SELECT 1 FROM sync_suspend)
BEGIN
  UPDATE stories SET updated_at = CAST(unixepoch('subsec') * 1000 AS INTEGER) WHERE id = NEW.story_id;
  INSERT INTO sync_vector (sync_id, device_id, counter)
  SELECT i.sync_id, d.device_id, 1
  FROM sync_identity i, sync_device d
  WHERE i.entity_type = 'story' AND i.local_id = NEW.story_id AND d.is_self = 1
  ON CONFLICT (sync_id, device_id) DO UPDATE SET counter = counter + 1;
END;

DROP TRIGGER sync_edit_entries_upd;
CREATE TRIGGER sync_edit_story_lorebook_entries_upd AFTER UPDATE ON story_lorebook_entries
WHEN NOT EXISTS (SELECT 1 FROM sync_suspend)
BEGIN
  UPDATE stories SET updated_at = CAST(unixepoch('subsec') * 1000 AS INTEGER) WHERE id = NEW.story_id;
  INSERT INTO sync_vector (sync_id, device_id, counter)
  SELECT i.sync_id, d.device_id, 1
  FROM sync_identity i, sync_device d
  WHERE i.entity_type = 'story' AND i.local_id = NEW.story_id AND d.is_self = 1
  ON CONFLICT (sync_id, device_id) DO UPDATE SET counter = counter + 1;
END;

DROP TRIGGER sync_edit_entries_del;
CREATE TRIGGER sync_edit_story_lorebook_entries_del AFTER DELETE ON story_lorebook_entries
WHEN NOT EXISTS (SELECT 1 FROM sync_suspend)
BEGIN
  UPDATE stories SET updated_at = CAST(unixepoch('subsec') * 1000 AS INTEGER) WHERE id = OLD.story_id;
  INSERT INTO sync_vector (sync_id, device_id, counter)
  SELECT i.sync_id, d.device_id, 1
  FROM sync_identity i, sync_device d
  WHERE i.entity_type = 'story' AND i.local_id = OLD.story_id AND d.is_self = 1
  ON CONFLICT (sync_id, device_id) DO UPDATE SET counter = counter + 1;
END;

DROP TRIGGER sync_edit_chapters_ins;
CREATE TRIGGER sync_edit_story_chapters_ins AFTER INSERT ON story_chapters
WHEN NOT EXISTS (SELECT 1 FROM sync_suspend)
BEGIN
  UPDATE stories SET updated_at = CAST(unixepoch('subsec') * 1000 AS INTEGER) WHERE id = NEW.story_id;
  INSERT INTO sync_vector (sync_id, device_id, counter)
  SELECT i.sync_id, d.device_id, 1
  FROM sync_identity i, sync_device d
  WHERE i.entity_type = 'story' AND i.local_id = NEW.story_id AND d.is_self = 1
  ON CONFLICT (sync_id, device_id) DO UPDATE SET counter = counter + 1;
END;

DROP TRIGGER sync_edit_chapters_upd;
CREATE TRIGGER sync_edit_story_chapters_upd AFTER UPDATE ON story_chapters
WHEN NOT EXISTS (SELECT 1 FROM sync_suspend)
BEGIN
  UPDATE stories SET updated_at = CAST(unixepoch('subsec') * 1000 AS INTEGER) WHERE id = NEW.story_id;
  INSERT INTO sync_vector (sync_id, device_id, counter)
  SELECT i.sync_id, d.device_id, 1
  FROM sync_identity i, sync_device d
  WHERE i.entity_type = 'story' AND i.local_id = NEW.story_id AND d.is_self = 1
  ON CONFLICT (sync_id, device_id) DO UPDATE SET counter = counter + 1;
END;

DROP TRIGGER sync_edit_chapters_del;
CREATE TRIGGER sync_edit_story_chapters_del AFTER DELETE ON story_chapters
WHEN NOT EXISTS (SELECT 1 FROM sync_suspend)
BEGIN
  UPDATE stories SET updated_at = CAST(unixepoch('subsec') * 1000 AS INTEGER) WHERE id = OLD.story_id;
  INSERT INTO sync_vector (sync_id, device_id, counter)
  SELECT i.sync_id, d.device_id, 1
  FROM sync_identity i, sync_device d
  WHERE i.entity_type = 'story' AND i.local_id = OLD.story_id AND d.is_self = 1
  ON CONFLICT (sync_id, device_id) DO UPDATE SET counter = counter + 1;
END;

DROP TRIGGER sync_edit_branches_ins;
CREATE TRIGGER sync_edit_story_branches_ins AFTER INSERT ON story_branches
WHEN NOT EXISTS (SELECT 1 FROM sync_suspend)
BEGIN
  UPDATE stories SET updated_at = CAST(unixepoch('subsec') * 1000 AS INTEGER) WHERE id = NEW.story_id;
  INSERT INTO sync_vector (sync_id, device_id, counter)
  SELECT i.sync_id, d.device_id, 1
  FROM sync_identity i, sync_device d
  WHERE i.entity_type = 'story' AND i.local_id = NEW.story_id AND d.is_self = 1
  ON CONFLICT (sync_id, device_id) DO UPDATE SET counter = counter + 1;
END;

DROP TRIGGER sync_edit_branches_upd;
CREATE TRIGGER sync_edit_story_branches_upd AFTER UPDATE ON story_branches
WHEN NOT EXISTS (SELECT 1 FROM sync_suspend)
BEGIN
  UPDATE stories SET updated_at = CAST(unixepoch('subsec') * 1000 AS INTEGER) WHERE id = NEW.story_id;
  INSERT INTO sync_vector (sync_id, device_id, counter)
  SELECT i.sync_id, d.device_id, 1
  FROM sync_identity i, sync_device d
  WHERE i.entity_type = 'story' AND i.local_id = NEW.story_id AND d.is_self = 1
  ON CONFLICT (sync_id, device_id) DO UPDATE SET counter = counter + 1;
END;

DROP TRIGGER sync_edit_branches_del;
CREATE TRIGGER sync_edit_story_branches_del AFTER DELETE ON story_branches
WHEN NOT EXISTS (SELECT 1 FROM sync_suspend)
BEGIN
  UPDATE stories SET updated_at = CAST(unixepoch('subsec') * 1000 AS INTEGER) WHERE id = OLD.story_id;
  INSERT INTO sync_vector (sync_id, device_id, counter)
  SELECT i.sync_id, d.device_id, 1
  FROM sync_identity i, sync_device d
  WHERE i.entity_type = 'story' AND i.local_id = OLD.story_id AND d.is_self = 1
  ON CONFLICT (sync_id, device_id) DO UPDATE SET counter = counter + 1;
END;

DROP TRIGGER sync_edit_checkpoints_ins;
CREATE TRIGGER sync_edit_story_checkpoints_ins AFTER INSERT ON story_checkpoints
WHEN NOT EXISTS (SELECT 1 FROM sync_suspend)
BEGIN
  UPDATE stories SET updated_at = CAST(unixepoch('subsec') * 1000 AS INTEGER) WHERE id = NEW.story_id;
  INSERT INTO sync_vector (sync_id, device_id, counter)
  SELECT i.sync_id, d.device_id, 1
  FROM sync_identity i, sync_device d
  WHERE i.entity_type = 'story' AND i.local_id = NEW.story_id AND d.is_self = 1
  ON CONFLICT (sync_id, device_id) DO UPDATE SET counter = counter + 1;
END;

DROP TRIGGER sync_edit_checkpoints_upd;
CREATE TRIGGER sync_edit_story_checkpoints_upd AFTER UPDATE ON story_checkpoints
WHEN NOT EXISTS (SELECT 1 FROM sync_suspend)
BEGIN
  UPDATE stories SET updated_at = CAST(unixepoch('subsec') * 1000 AS INTEGER) WHERE id = NEW.story_id;
  INSERT INTO sync_vector (sync_id, device_id, counter)
  SELECT i.sync_id, d.device_id, 1
  FROM sync_identity i, sync_device d
  WHERE i.entity_type = 'story' AND i.local_id = NEW.story_id AND d.is_self = 1
  ON CONFLICT (sync_id, device_id) DO UPDATE SET counter = counter + 1;
END;

DROP TRIGGER sync_edit_checkpoints_del;
CREATE TRIGGER sync_edit_story_checkpoints_del AFTER DELETE ON story_checkpoints
WHEN NOT EXISTS (SELECT 1 FROM sync_suspend)
BEGIN
  UPDATE stories SET updated_at = CAST(unixepoch('subsec') * 1000 AS INTEGER) WHERE id = OLD.story_id;
  INSERT INTO sync_vector (sync_id, device_id, counter)
  SELECT i.sync_id, d.device_id, 1
  FROM sync_identity i, sync_device d
  WHERE i.entity_type = 'story' AND i.local_id = OLD.story_id AND d.is_self = 1
  ON CONFLICT (sync_id, device_id) DO UPDATE SET counter = counter + 1;
END;

DROP TRIGGER sync_edit_embedded_images_ins;
CREATE TRIGGER sync_edit_story_entry_images_ins AFTER INSERT ON story_entry_images
WHEN NOT EXISTS (SELECT 1 FROM sync_suspend)
BEGIN
  UPDATE stories SET updated_at = CAST(unixepoch('subsec') * 1000 AS INTEGER) WHERE id = NEW.story_id;
  INSERT INTO sync_vector (sync_id, device_id, counter)
  SELECT i.sync_id, d.device_id, 1
  FROM sync_identity i, sync_device d
  WHERE i.entity_type = 'story' AND i.local_id = NEW.story_id AND d.is_self = 1
  ON CONFLICT (sync_id, device_id) DO UPDATE SET counter = counter + 1;
END;

DROP TRIGGER sync_edit_embedded_images_upd;
CREATE TRIGGER sync_edit_story_entry_images_upd AFTER UPDATE ON story_entry_images
WHEN NOT EXISTS (SELECT 1 FROM sync_suspend)
BEGIN
  UPDATE stories SET updated_at = CAST(unixepoch('subsec') * 1000 AS INTEGER) WHERE id = NEW.story_id;
  INSERT INTO sync_vector (sync_id, device_id, counter)
  SELECT i.sync_id, d.device_id, 1
  FROM sync_identity i, sync_device d
  WHERE i.entity_type = 'story' AND i.local_id = NEW.story_id AND d.is_self = 1
  ON CONFLICT (sync_id, device_id) DO UPDATE SET counter = counter + 1;
END;

DROP TRIGGER sync_edit_embedded_images_del;
CREATE TRIGGER sync_edit_story_entry_images_del AFTER DELETE ON story_entry_images
WHEN NOT EXISTS (SELECT 1 FROM sync_suspend)
BEGIN
  UPDATE stories SET updated_at = CAST(unixepoch('subsec') * 1000 AS INTEGER) WHERE id = OLD.story_id;
  INSERT INTO sync_vector (sync_id, device_id, counter)
  SELECT i.sync_id, d.device_id, 1
  FROM sync_identity i, sync_device d
  WHERE i.entity_type = 'story' AND i.local_id = OLD.story_id AND d.is_self = 1
  ON CONFLICT (sync_id, device_id) DO UPDATE SET counter = counter + 1;
END;

DROP TRIGGER sync_edit_time_anchors_ins;
CREATE TRIGGER sync_edit_story_time_anchors_ins AFTER INSERT ON story_time_anchors
WHEN NOT EXISTS (SELECT 1 FROM sync_suspend)
BEGIN
  UPDATE stories SET updated_at = CAST(unixepoch('subsec') * 1000 AS INTEGER) WHERE id = NEW.story_id;
  INSERT INTO sync_vector (sync_id, device_id, counter)
  SELECT i.sync_id, d.device_id, 1
  FROM sync_identity i, sync_device d
  WHERE i.entity_type = 'story' AND i.local_id = NEW.story_id AND d.is_self = 1
  ON CONFLICT (sync_id, device_id) DO UPDATE SET counter = counter + 1;
END;

DROP TRIGGER sync_edit_time_anchors_upd;
CREATE TRIGGER sync_edit_story_time_anchors_upd AFTER UPDATE ON story_time_anchors
WHEN NOT EXISTS (SELECT 1 FROM sync_suspend)
BEGIN
  UPDATE stories SET updated_at = CAST(unixepoch('subsec') * 1000 AS INTEGER) WHERE id = NEW.story_id;
  INSERT INTO sync_vector (sync_id, device_id, counter)
  SELECT i.sync_id, d.device_id, 1
  FROM sync_identity i, sync_device d
  WHERE i.entity_type = 'story' AND i.local_id = NEW.story_id AND d.is_self = 1
  ON CONFLICT (sync_id, device_id) DO UPDATE SET counter = counter + 1;
END;

DROP TRIGGER sync_edit_time_anchors_del;
CREATE TRIGGER sync_edit_story_time_anchors_del AFTER DELETE ON story_time_anchors
WHEN NOT EXISTS (SELECT 1 FROM sync_suspend)
BEGIN
  UPDATE stories SET updated_at = CAST(unixepoch('subsec') * 1000 AS INTEGER) WHERE id = OLD.story_id;
  INSERT INTO sync_vector (sync_id, device_id, counter)
  SELECT i.sync_id, d.device_id, 1
  FROM sync_identity i, sync_device d
  WHERE i.entity_type = 'story' AND i.local_id = OLD.story_id AND d.is_self = 1
  ON CONFLICT (sync_id, device_id) DO UPDATE SET counter = counter + 1;
END;
