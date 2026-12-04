const migrations = [String.raw`
CREATE TABLE academic_sectors (
  code TEXT PRIMARY KEY CHECK(length(code) BETWEEN 2 AND 32), name TEXT NOT NULL UNIQUE CHECK(length(trim(name))>0)
);
CREATE TABLE academic_years (
  id INTEGER PRIMARY KEY, name TEXT NOT NULL UNIQUE, starts_on TEXT NOT NULL, ends_on TEXT NOT NULL,
  closed INTEGER NOT NULL DEFAULT 0 CHECK(closed IN (0,1)), CHECK(starts_on<=ends_on)
);
CREATE TABLE academic_classes (
  id INTEGER PRIMARY KEY, year_id INTEGER NOT NULL REFERENCES academic_years(id),
  sector_code TEXT NOT NULL REFERENCES academic_sectors(code), name TEXT NOT NULL CHECK(length(trim(name))>0),
  UNIQUE(year_id,name), UNIQUE(id,year_id)
);
CREATE TABLE academic_teachers (
  class_id INTEGER NOT NULL REFERENCES academic_classes(id), email TEXT NOT NULL REFERENCES users(email), PRIMARY KEY(class_id,email)
);
CREATE TABLE academic_people (
  id INTEGER PRIMARY KEY, name TEXT NOT NULL CHECK(length(trim(name))>0), version INTEGER NOT NULL DEFAULT 1 CHECK(version>=1),
  legacy_student_id INTEGER UNIQUE
);
CREATE TABLE academic_enrollments (
  id INTEGER PRIMARY KEY, person_id INTEGER NOT NULL REFERENCES academic_people(id),
  class_id INTEGER NOT NULL, year_id INTEGER NOT NULL, display_name TEXT NOT NULL, joined_on TEXT NOT NULL, ended_on TEXT,
  CHECK(ended_on IS NULL OR ended_on>=joined_on), UNIQUE(id,class_id), UNIQUE(person_id,class_id,joined_on),
  FOREIGN KEY(class_id,year_id) REFERENCES academic_classes(id,year_id)
);
CREATE UNIQUE INDEX academic_one_active_enrollment ON academic_enrollments(year_id,person_id) WHERE ended_on IS NULL;
CREATE INDEX academic_enrollments_by_class ON academic_enrollments(class_id,joined_on);
CREATE INDEX academic_enrollments_by_person ON academic_enrollments(person_id,year_id);
CREATE TABLE academic_sessions (
  id INTEGER PRIMARY KEY, class_id INTEGER NOT NULL REFERENCES academic_classes(id), held_on TEXT NOT NULL,
  slot INTEGER NOT NULL CHECK(slot BETWEEN 1 AND 20), title TEXT NOT NULL, state TEXT NOT NULL CHECK(state IN ('planned','held','cancelled')),
  version INTEGER NOT NULL DEFAULT 1 CHECK(version>=1), UNIQUE(class_id,held_on,slot), UNIQUE(id,class_id)
);
CREATE TABLE academic_attendance (
  class_id INTEGER NOT NULL, session_id INTEGER NOT NULL, enrollment_id INTEGER NOT NULL,
  status TEXT CHECK(status IN ('present','late','absent')), reason TEXT NOT NULL, version INTEGER NOT NULL CHECK(version>=1),
  CHECK((status='absent' AND length(trim(reason))>0) OR (coalesce(status,'')<>'absent' AND reason='')),
  PRIMARY KEY(session_id,enrollment_id), FOREIGN KEY(session_id,class_id) REFERENCES academic_sessions(id,class_id),
  FOREIGN KEY(enrollment_id,class_id) REFERENCES academic_enrollments(id,class_id)
);
CREATE TABLE academic_assessments (
  id INTEGER PRIMARY KEY, class_id INTEGER NOT NULL REFERENCES academic_classes(id), title TEXT NOT NULL,
  position INTEGER NOT NULL CHECK(position BETWEEN 1 AND 40), max_points INTEGER NOT NULL CHECK(max_points BETWEEN 1 AND 10000),
  version INTEGER NOT NULL DEFAULT 1 CHECK(version>=1), UNIQUE(class_id,position), UNIQUE(id,class_id)
);
CREATE TABLE academic_marks (
  class_id INTEGER NOT NULL, assessment_id INTEGER NOT NULL, enrollment_id INTEGER NOT NULL,
  points INTEGER CHECK(points>=0), version INTEGER NOT NULL CHECK(version>=1), PRIMARY KEY(assessment_id,enrollment_id),
  FOREIGN KEY(assessment_id,class_id) REFERENCES academic_assessments(id,class_id),
  FOREIGN KEY(enrollment_id,class_id) REFERENCES academic_enrollments(id,class_id)
);
CREATE TRIGGER academic_marks_limit_insert BEFORE INSERT ON academic_marks
WHEN NEW.points>(SELECT max_points FROM academic_assessments WHERE id=NEW.assessment_id)
BEGIN SELECT RAISE(ABORT,'academic mark exceeds maximum'); END;
CREATE TRIGGER academic_marks_limit_update BEFORE UPDATE ON academic_marks
WHEN NEW.points>(SELECT max_points FROM academic_assessments WHERE id=NEW.assessment_id)
BEGIN SELECT RAISE(ABORT,'academic mark exceeds maximum'); END;
CREATE TRIGGER academic_assessment_limit BEFORE UPDATE OF max_points ON academic_assessments
WHEN NEW.max_points<(SELECT max(points) FROM academic_marks WHERE assessment_id=NEW.id)
BEGIN SELECT RAISE(ABORT,'academic maximum is below recorded marks'); END;
CREATE TABLE academic_policies (
  class_id INTEGER NOT NULL REFERENCES academic_classes(id), revision INTEGER NOT NULL CHECK(revision>=1),
  definition TEXT NOT NULL CHECK(json_valid(definition)), actor TEXT NOT NULL, created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY(class_id,revision)
);
CREATE TABLE academic_audit (
  id INTEGER PRIMARY KEY, year_id INTEGER REFERENCES academic_years(id), class_id INTEGER REFERENCES academic_classes(id),
  actor TEXT NOT NULL, action TEXT NOT NULL, target TEXT NOT NULL, detail TEXT NOT NULL CHECK(json_valid(detail)),
  occurred_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);
CREATE INDEX academic_audit_by_year ON academic_audit(year_id,id);
CREATE TABLE academic_legacy_imports (
  source TEXT PRIMARY KEY, year_id INTEGER NOT NULL REFERENCES academic_years(id), imported_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);
INSERT INTO academic_sectors VALUES ('chi','Chiên Con'),('au','Ấu'),('thieu','Thiếu'),('nghia','Nghĩa'),('hiep','Hiệp'),('du','Dự Trưởng');
`, String.raw`
ALTER TABLE academic_classes ADD COLUMN version INTEGER NOT NULL DEFAULT 1 CHECK(version>=1);
CREATE TRIGGER academic_attendance_reason_insert BEFORE INSERT ON academic_attendance
WHEN NEW.status IS NULL AND NEW.reason<>''
BEGIN SELECT RAISE(ABORT,'academic attendance empty cell cannot have a reason'); END;
CREATE TRIGGER academic_attendance_reason_update BEFORE UPDATE ON academic_attendance
WHEN NEW.status IS NULL AND NEW.reason<>''
BEGIN SELECT RAISE(ABORT,'academic attendance empty cell cannot have a reason'); END;
`, String.raw`
ALTER TABLE academic_classes ADD COLUMN source_code TEXT;
CREATE UNIQUE INDEX academic_classes_workbook_source ON academic_classes(year_id,source_code) WHERE source_code IS NOT NULL;
ALTER TABLE academic_sessions ADD COLUMN notes TEXT NOT NULL DEFAULT '';
ALTER TABLE academic_sessions ADD COLUMN source_title TEXT;
ALTER TABLE academic_sessions ADD COLUMN source_notes TEXT;
ALTER TABLE academic_sessions ADD COLUMN source_key TEXT;
CREATE UNIQUE INDEX academic_sessions_workbook_source ON academic_sessions(class_id,source_key) WHERE source_key IS NOT NULL;
CREATE TABLE academic_class_directory (
  class_id INTEGER NOT NULL REFERENCES academic_classes(id), name TEXT NOT NULL, position INTEGER NOT NULL,
  PRIMARY KEY(class_id,name)
);
`];

export function migrateAcademic(db, transaction) {
  transaction(() => {
    db.exec(`CREATE TABLE IF NOT EXISTS academic_migrations (
      version INTEGER PRIMARY KEY, applied_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP)`);
    const versions = new Set(db.prepare('SELECT version FROM academic_migrations').all().map(({ version }) => version));
    for (const [index, sql] of migrations.entries()) {
      const version = index + 1;
      if (versions.has(version)) continue;
      db.exec(sql);
      db.prepare('INSERT INTO academic_migrations(version) VALUES (?)').run(version);
    }
  });
}
