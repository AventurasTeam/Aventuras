-- One Style Reviewer result per entry: the newest entry the review read. A review lives as long as
-- that entry, so a regenerate, a revert or a deletion takes it along, and a branch inherits it with
-- the entry. A failed review has NULL phrases and a failure message.
--
-- ON DELETE CASCADE is safe only while no path deletes an entry and re-inserts it under the same id.
-- Written by the app on its own after a counted narration, so sync does not count it as an edit.
CREATE TABLE IF NOT EXISTS style_reviews (
    id TEXT PRIMARY KEY,
    story_id TEXT NOT NULL,
    entry_id TEXT NOT NULL UNIQUE,
    phrases TEXT,
    overall_assessment TEXT NOT NULL,
    reviewed_entry_count INTEGER NOT NULL,
    failure TEXT,
    created_at INTEGER NOT NULL,
    FOREIGN KEY (story_id) REFERENCES stories(id) ON DELETE CASCADE,
    FOREIGN KEY (entry_id) REFERENCES story_entries(id) ON DELETE CASCADE
);

CREATE INDEX IF NOT EXISTS idx_style_reviews_story ON style_reviews(story_id);

ALTER TABLE stories DROP COLUMN style_review_state;
