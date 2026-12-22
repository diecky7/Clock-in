export interface Release {
  version: string
  date: string
  changes: string[]
}

/** Newest first. Keep `package.json` version equal to the first entry. */
export const CHANGELOG: Release[] = [
  {
    version: '1.22.0',
    date: '2026-12-22',
    changes: ['Black and white again, with the same new layout', 'The map pictures have black and white swapped'],
  },
  {
    version: '1.21.0',
    date: '2026-12-22',
    changes: [
      'New look on every screen: grouped cards with their titles outside, blue for what you can tap, light and dark',
      'The title sits in the middle, with Done (or Cancel on forms) on the right',
      'An address and Tomorrow’s job now open as a full screen',
    ],
  },
  {
    version: '1.20.0',
    date: '2026-12-21',
    changes: ['Tighter screens: shorter rows and titles, less space between blocks, so more fits without scrolling'],
  },
  {
    version: '1.19.1',
    date: '2026-12-21',
    changes: ['The three map buttons are now together on one card, showing only the pictures'],
  },
  {
    version: '1.19.0',
    date: '2026-12-21',
    changes: ['New pictures on the Apple Maps, Google Maps and Waze buttons'],
  },
  {
    version: '1.18.0',
    date: '2026-12-21',
    changes: [
      "Home: a flag button holds tomorrow's job address, with Apple Maps, Google Maps and Waze; you can edit or delete it",
      'Places shows the last 2 addresses you worked at first',
    ],
  },
  {
    version: '1.17.0',
    date: '2026-12-17',
    changes: [
      "A second job today for the same employer joins the day's entry; with time between the jobs it asks whether that time counts as work or as a break",
      'A day can hold several addresses; the PDF, Places and Edit show all of them',
      'For today, Out starts as the current time rounded to the nearest 30 minutes (In stays your default start)',
      'Settings: choose how many recent addresses a new entry lists (0 to 10, default 2); the list shows where you worked last',
      'Fixes: a ZIP check can no longer overwrite a clock out saved at the same time, and a fast double tap on Save saves once',
    ],
  },
  {
    version: '1.16.0',
    date: '2026-12-10',
    changes: [
      'Receive payment is now one employer at a time: pick who paid and type the amount, with no boxes to tick',
      'The money pays off what he owes from the oldest day forward; what is not covered stays owed for the next payment',
      'More than he owed is recorded as a bonus, with no question asked',
      'To receive on Home is now everything he owes on every date, the same figure the payment form starts from',
    ],
  },
  {
    version: '1.15.1',
    date: '2026-12-04',
    changes: ['Every row shows when the shift started and ended (7:00 AM – 3:30 PM), also under All employers'],
  },
  {
    version: '1.15.0',
    date: '2026-11-24',
    changes: [
      'Tap a row to edit it, delete it or see its payment; the sheet says whether it was received',
      '"To receive $X ›" opens what is still owed; partly received rows show "$X left"; received rows fade',
      'New entry and expense: "Change" next to the fixed employer',
      'Undo has a full-size tap area',
      'Update app and the version moved to Settings; the storage notice has Back up now',
    ],
  },
  {
    version: '1.14.0',
    date: '2026-11-24',
    changes: [
      'Home: arrows beside the dates move to the previous or next period',
      'Home: tap the dates to go back to the current week, two weeks or month',
    ],
  },
  {
    version: '1.13.2',
    date: '2026-11-24',
    changes: ['Home: the employer and Weekly / Biweekly / Monthly choices look like the dates at the top'],
  },
  {
    version: '1.13.1',
    date: '2026-11-24',
    changes: ['Home: the dates use the same pill design as the employer and period choices'],
  },
  {
    version: '1.13.0',
    date: '2026-11-24',
    changes: [
      'Home: the dates sit above the total; tap them to jump to any week, two weeks or month',
      'Employer and Weekly / Biweekly / Monthly choices sit side by side above the list',
    ],
  },
  {
    version: '1.12.1',
    date: '2026-11-24',
    changes: ['Mark older work as received: a quick double tap can no longer save it twice'],
  },
  {
    version: '1.12.0',
    date: '2026-11-18',
    changes: [
      'Receive payment: choose Full or Partial',
      'Full fills in the expected amount; a different amount needs a tick ("Accept $5.00 less") and then everything is settled',
      'Partial pays the oldest entries first and the rest stays to receive; part-paid entries come back next time with what is left',
      'Home: ✓ received, half circle for part-received; a row paid in two goes shows both payments',
    ],
  },
  {
    version: '1.11.0',
    date: '2026-11-18',
    changes: [
      'Smaller Undo notice',
      'A received payment lists the entries and expenses it paid for',
      'Tap an open row to see what is still to receive in the period, with a Receive payment shortcut',
      'Settings → Mark older work as received: settles everything before the latest two weeks with data',
    ],
  },
  {
    version: '1.10.0',
    date: '2026-11-18',
    changes: [
      'Receive payment (on the + button): tick what was paid in the period, enter the amount received, and choose Cash or Zelle with the account',
      'The difference is shown; when you got less, you can keep the rest as still to receive',
      'Home shows what is still to receive under the total, and a ✓ on received rows; tap one to see or undo its payment',
      'Every change can be undone for 3.5 seconds from the Undo button at the bottom',
      'Bank accounts are listed in Settings',
    ],
  },
  {
    version: '1.9.0',
    date: '2026-11-18',
    changes: [
      'Settings: default start of the two-week period, with its end shown; the week shows the day it ends',
      'An employer\'s own two-week date is now optional and overrides the default',
    ],
  },
  {
    version: '1.8.0',
    date: '2026-11-13',
    changes: [
      'Side job: log work you do on your own — pick Side job, write the service and set the hourly rate right on the entry screen',
      'Side job shows up in the home menu, Export (each row with its own rate and service), Summary, Places and expenses',
      'Side job never replaces your usual employer as the default',
    ],
  },
  {
    version: '1.7.3',
    date: '2026-10-28',
    changes: ['Export: each option shows how many entries it covers, e.g. Overtime pay (2); options with none are switched off and locked'],
  },
  {
    version: '1.7.2',
    date: '2026-10-27',
    changes: ['Arrow buttons removed from the home and Summary screens; swipe to change the period'],
  },
  {
    version: '1.7.1',
    date: '2026-10-27',
    changes: ['Employer, dates and arrows sit side by side on one line at the top of the home screen'],
  },
  {
    version: '1.7.0',
    date: '2026-10-27',
    changes: [
      'Employer menu on the home screen: one employer or All employers; it opens on the one used last',
      'New entries and expenses go to the employer chosen there (the choice is offered only under All employers)',
      'With one employer chosen, each row shows the shift times; Export opens with that employer ticked',
    ],
  },
  {
    version: '1.6.1',
    date: '2026-10-27',
    changes: [
      'The "saved address nearby" question opens in its own box, showing the saved address and the one found',
      'GPS coordinates no longer get a stray space ("-71. 41010")',
    ],
  },
  {
    version: '1.6.0',
    date: '2026-10-20',
    changes: [
      'Export a weekly, biweekly or monthly PDF; it opens on the period shown on the home screen',
      'Biweekly PDFs follow the employer\'s pay period; overtime is still judged on whole work weeks',
    ],
  },
  {
    version: '1.5.0',
    date: '2026-10-20',
    changes: ['Each employer can set the day its biweekly pay period starts; the home screen\'s Biweekly view follows it'],
  },
  {
    version: '1.4.0',
    date: '2026-10-20',
    changes: [
      'Home screen: tap the dates to show it weekly, biweekly or monthly; the arrows and swipe move by that period',
      'Delete an address from Places (past entries keep it)',
      'Monthly totals keep overtime earned in a week that crosses the month edge',
    ],
  },
  {
    version: '1.3.2',
    date: '2026-10-09',
    changes: ['Hours are shown as hours and minutes (7h 50m) everywhere, including the PDF, instead of decimals'],
  },
  {
    version: '1.3.1',
    date: '2026-10-08',
    changes: ['Summary is more compact and fits on one screen'],
  },
  {
    version: '1.3.0',
    date: '2026-10-08',
    changes: ['Summary: one card per figure (total, hours, overtime, earnings, expenses) with weekly, monthly and yearly rows'],
  },
  {
    version: '1.2.1',
    date: '2026-10-08',
    changes: ['Swiping to change week works from anywhere on the screen, including the edges, and needs half the screen width', 'Same swipe on the Summary screen'],
  },
  {
    version: '1.2.0',
    date: '2026-10-08',
    changes: [
      'Swipe left or right to change week, with a slide animation',
      'Newest entries first on the home screen',
      'New entries and expenses start on the employer you used last',
      'Refresh button, version number and this changelog',
    ],
  },
  {
    version: '1.1.0',
    date: '2026-10-07',
    changes: [
      'Small menu on the + button',
      'Summary screen: week, month and year totals',
      'Card titles in a band, larger titles and even spacing on every screen',
    ],
  },
  {
    version: '1.0.0',
    date: '2026-10-06',
    changes: [
      'Addresses: short USPS style in lists, full in the address box, ZIP codes verified, copy buttons',
      'Directions to Apple Maps, Google Maps or Waze from any saved address',
      'Ask which address to use when you start near a saved one',
      'Money fields fill from the right, like a cash register',
      'Clock icon, one default schedule, map that shows streets',
    ],
  },
  {
    version: '0.1.0',
    date: '2026-10-05',
    changes: [
      'Manual hour entries with employers, hourly rates and overtime after 40 h',
      'Weekly balance, expenses with receipt photos',
      'PDF export for your employer, backup export and import',
    ],
  },
]
