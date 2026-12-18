CREATE TABLE responses (
  id TEXT PRIMARY KEY,
  survey_id TEXT NOT NULL,
  definition_hash TEXT NOT NULL,
  outcome TEXT NOT NULL CHECK (outcome IN ('complete', 'screen-out')),
  duration_seconds INTEGER NOT NULL CHECK (duration_seconds >= 0),
  answers TEXT NOT NULL,
  hidden TEXT NOT NULL,
  meta TEXT NOT NULL
);

-- No rowid, response id, or timestamp: contacts cannot be ordered or joined against responses.
CREATE TABLE contacts (
  email TEXT PRIMARY KEY
) WITHOUT ROWID;
