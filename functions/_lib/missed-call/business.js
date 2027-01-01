// Everything that belongs to this one company. For another company, only this file changes.
export const business = {
  name: 'Wrenhollow Painting',
  timeZone: 'America/Chicago',
  towns: ['Tarnwick', 'Ellery Falls', 'Dunmoor', 'Cobbet'],
  pipeline: 'Painting jobs',
  stages: { new: 'New call', booked: 'Visit booked', person: 'Needs a person', closed: 'Closed' },
  calendar: 'Estimate visits',
  nudgeAfterHours: 3, dayStart: 9, dayEnd: 19,
};
const works = { interior: 'the inside', exterior: 'the outside', both: 'inside and outside' };
export const say = {
  intro: () => `Hi, this is the automated assistant of ${business.name}.`,
  greet: () => 'Sorry we missed your call! What would you like painted, inside or outside?',
  work: () => 'What would you like painted, inside or outside?',
  town: () => 'Which town is the house in?',
  maybeTown: (town) => `Do you mean ${town}?`,
  which: () => 'Which of the times suits you? Just answer with the number, or tell me another day.',
  notNeeded: () => 'No problem, thanks for telling me. Write to me any time if you need a painter.',
  offer: (work, slots) => `We can come and look at ${works[work]}, free of charge. Which time is best?\n${slots.map((s, i) => `${i + 1}) ${s}`).join('\n')}\nJust answer with the number, or tell me another day.`,
  move: (slots) => `No problem. Which of these is better?\n${slots.map((s, i) => `${i + 1}) ${s}`).join('\n')}`,
  others: (slots) => `Sure, these are free:\n${slots.map((s, i) => `${i + 1}) ${s}`).join('\n')}`,
  noSuchTime: (slots) => `I have nothing free then. The nearest times are:\n${slots.map((s, i) => `${i + 1}) ${s}`).join('\n')}`,
  taken: (slots) => `Sorry, that time was just taken. These are free:\n${slots.map((s, i) => `${i + 1}) ${s}`).join('\n')}`,
  booked: (slot) => `You're booked: ${slot}. If something changes, just write to me here.`,
  address: (named) => (named ? 'What is the street address?' : 'What is the street address, and what name should we put down?'),
  thanksAddress: (slot) => `Thank you, I have written that down. See you ${slot}.`,
  known: () => 'Sorry we missed your call! A colleague will call you back.',
  moved: (slot) => `Done, your visit is now ${slot}.`,
  cancelled: () => 'Your visit is cancelled. Write to me any time if you want a new one.',
  // The town comes from the customer. Only something that looks like a name is repeated.
  outside: (town) => `Thanks for asking. Sadly we don't work ${/^\p{L}(?:[\p{L}'’ -]|\.(?= )){1,24}$/u.test(town) && town.split(/\s+/).length <= 3 ? `in ${town}` : 'there'}. We cover ${business.towns.slice(0, -1).join(', ')} and ${business.towns.at(-1)}.`,
  price: () => 'The price depends on the rooms and the walls, so we look first. The visit is free.',
  passOn: () => 'Good question, a colleague will answer that one.',
  person: () => 'I will ask a colleague to get back to you here.',
  noSlots: () => 'Our calendar is full at the moment. A colleague will write to you with a time.',
  nudge: () => 'Do you still need a painter? Just answer here and I will find you a time.',
};
