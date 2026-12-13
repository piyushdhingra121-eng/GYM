export async function register() {
  // The reminder timer and the database check need the Node.js server, not the Edge runtime.
  if (process.env.NEXT_RUNTIME === "nodejs") {
    const { startReminderScheduler } = await import("@backend/reminder-scheduler");
    startReminderScheduler();

    // Connect to the database as soon as the server starts (npm run dev, npm start) and say in the terminal which one
    // it is. Not awaited on purpose: register() has to finish before the server can answer anything.
    const { announceDatabase } = await import("@backend/db-status");
    void announceDatabase();
  }
}
