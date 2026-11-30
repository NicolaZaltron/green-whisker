// Usage: NODE_PATH=$PWD/node_modules node scripts/test_reminders.js
const { execFileSync } = require('child_process');
const fs = require('fs');
const os = require('os');
const path = require('path');
const assert = require('assert');

const root = path.join(__dirname, '..');
const outDir = fs.mkdtempSync(path.join(os.tmpdir(), 'gw-reminders-'));

// Compile types and utils with tsc
execFileSync(
  path.join(root, 'node_modules/.bin/tsc'),
  [
    '--ignoreConfig',
    path.join(root, 'src/types/reminder.ts'),
    path.join(root, 'src/utils/reminderTriggers.ts'),
    '--outDir', outDir,
    '--module', 'commonjs',
    '--target', 'es2019',
    '--skipLibCheck'
  ],
  { stdio: 'inherit' }
);

const { parseTime, getTriggersForReminder, countPendingTriggers } = require(path.join(outDir, 'utils/reminderTriggers.js'));

let passed = 0;
const check = (label, fn) => {
  fn();
  passed++;
  console.log('ok  ', label);
};

// 1. parseTime tests
check('parseTime accepts valid 24h times', () => {
  assert.deepStrictEqual(parseTime('00:00'), { hour: 0, minute: 0 });
  assert.deepStrictEqual(parseTime('09:30'), { hour: 9, minute: 30 });
  assert.deepStrictEqual(parseTime('23:59'), { hour: 23, minute: 59 });
  assert.deepStrictEqual(parseTime('8:05'), { hour: 8, minute: 5 });
});

check('parseTime rejects invalid formats and out-of-range times', () => {
  assert.strictEqual(parseTime(''), null);
  assert.strictEqual(parseTime('24:00'), null);
  assert.strictEqual(parseTime('12:60'), null);
  assert.strictEqual(parseTime('abc'), null);
  assert.strictEqual(parseTime(null), null);
  assert.strictEqual(parseTime(undefined), null);
});

// 2. Daily reminder triggers
check('Daily reminder produces 1 daily trigger per valid time', () => {
  const reminder = {
    id: 'r1',
    name: 'B12 Daily',
    enabled: true,
    times: ['08:00', '20:00'],
    days: [1, 2, 3, 4, 5, 6, 7], // 7 days = daily
  };
  const triggers = getTriggersForReminder(reminder);
  assert.strictEqual(triggers.length, 2);
  assert.strictEqual(triggers[0].type, 'daily');
  assert.strictEqual(triggers[0].hour, 8);
  assert.strictEqual(triggers[0].minute, 0);
  assert.strictEqual(triggers[1].type, 'daily');
  assert.strictEqual(triggers[1].hour, 20);
  assert.strictEqual(triggers[1].minute, 0);
});

// 3. Weekly reminder triggers
check('Specific days produce days * times weekly triggers', () => {
  const reminder = {
    id: 'r2',
    name: 'B12 Twice Weekly',
    enabled: true,
    times: ['09:00'],
    days: [2, 5], // Mon, Thu
  };
  const triggers = getTriggersForReminder(reminder);
  assert.strictEqual(triggers.length, 2);
  assert.strictEqual(triggers[0].type, 'weekly');
  assert.strictEqual(triggers[0].weekday, 2);
  assert.strictEqual(triggers[0].hour, 9);
  assert.strictEqual(triggers[1].type, 'weekly');
  assert.strictEqual(triggers[1].weekday, 5);
  assert.strictEqual(triggers[1].hour, 9);
});

check('Multiple times on specific days multiply correctly', () => {
  const reminder = {
    id: 'r3',
    name: 'Enzyme on Lunch and Dinner',
    enabled: true,
    times: ['12:30', '19:45'],
    days: [2, 3, 4], // 3 days x 2 times = 6 triggers
  };
  const triggers = getTriggersForReminder(reminder);
  assert.strictEqual(triggers.length, 6);
  triggers.forEach(t => assert.strictEqual(t.type, 'weekly'));
});

// 4. Disabled reminder
check('Disabled reminder produces 0 triggers', () => {
  const reminder = {
    id: 'r4',
    name: 'Paused',
    enabled: false,
    times: ['09:00'],
    days: [1, 2, 3, 4, 5, 6, 7],
  };
  const triggers = getTriggersForReminder(reminder);
  assert.strictEqual(triggers.length, 0);
});

// 5. Deduplication and invalid times filtering
check('Duplicate times and invalid entries are ignored', () => {
  const reminder = {
    id: 'r5',
    name: 'Messy input',
    enabled: true,
    times: ['09:00', '09:00', 'invalid', '25:00'],
    days: [2, 2, 8, -1], // only 2 is valid
  };
  const triggers = getTriggersForReminder(reminder);
  assert.strictEqual(triggers.length, 1);
  assert.strictEqual(triggers[0].weekday, 2);
  assert.strictEqual(triggers[0].hour, 9);
  assert.strictEqual(triggers[0].minute, 0);
});

// 6. countPendingTriggers
check('countPendingTriggers sums across all reminders', () => {
  const reminders = [
    { id: '1', name: 'A', enabled: true, times: ['09:00'], days: [1, 2, 3, 4, 5, 6, 7] }, // 1 daily
    { id: '2', name: 'B', enabled: true, times: ['12:00', '18:00'], days: [2, 5] },        // 4 weekly
    { id: '3', name: 'C', enabled: false, times: ['10:00'], days: [1, 2, 3, 4, 5, 6, 7] }, // 0 (disabled)
  ];
  assert.strictEqual(countPendingTriggers(reminders), 5);
});

console.log(`\nAll ${passed} tests passed successfully!`);
