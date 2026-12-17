const pool = require('../db/pool');

const INTERVAL_MS = 60_000;

async function processOverdueDoses() {
  const result = await pool.query(`WITH clinic_time AS (
      SELECT c.id AS clinic_id, c.time_zone, c.missed_dose_grace_minutes,
        now() AT TIME ZONE c.time_zone AS local_now
      FROM clinics c
    ), due AS (
      SELECT p.id AS patient_id, m.id AS medication_id,
        ((ct.local_now::date + st.scheduled_time) AT TIME ZONE ct.time_zone) AS scheduled_for,
        ct.missed_dose_grace_minutes
      FROM clinic_time ct
      JOIN patients p ON p.clinic_id = ct.clinic_id
      JOIN medications m ON m.patient_id = p.id AND m.active = true
      JOIN medication_schedule_times st ON st.medication_id = m.id
      WHERE ct.local_now >= ct.local_now::date + st.scheduled_time
        + make_interval(mins => ct.missed_dose_grace_minutes)
    ), missed AS (
      INSERT INTO dose_events (patient_id, medication_id, scheduled_for, status)
      SELECT patient_id, medication_id, scheduled_for, 'missed' FROM due
      WHERE true
      ON CONFLICT (medication_id, scheduled_for) DO NOTHING
      RETURNING id, patient_id, medication_id, scheduled_for
    )
    INSERT INTO alerts (patient_id, dose_event_id, message)
    SELECT missed.patient_id, missed.id,
      'No dose was recorded within ' || due.missed_dose_grace_minutes || ' minutes of its scheduled time.'
    FROM missed
    JOIN due ON due.patient_id = missed.patient_id
      AND due.medication_id = missed.medication_id
      AND due.scheduled_for = missed.scheduled_for
    RETURNING id`);

  if (result.rowCount) {
    console.log(`Dose scheduler created ${result.rowCount} overdue follow-up alert(s).`);
  }
}

function startDoseScheduler() {
  let running = false;
  const run = async () => {
    if (running) return;
    running = true;
    try {
      await processOverdueDoses();
    } catch (error) {
      console.error('Dose scheduler failed:', error.message);
    } finally {
      running = false;
    }
  };

  void run();
  const timer = setInterval(run, INTERVAL_MS);
  timer.unref();
  console.log('Dose scheduler started; checking clinic schedules every minute.');
  return () => clearInterval(timer);
}

module.exports = { startDoseScheduler };
