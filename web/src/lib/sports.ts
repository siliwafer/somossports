/**
 * Every sport TeamLedger knows by name. A team's `sport` is one of these ids,
 * or any other lowercase name a coach typed (shown as typed, capitalised).
 * The iOS (Sports.swift) and Android (Sports.kt) apps carry the same list.
 *
 *  - `game`: what a competition is called ("Bayside vs. Eagles" is a match in
 *    soccer, a meet in swimming). Used for the `game` event type.
 *  - `solo`: athletes compete as individuals, so a meet may have no opponent.
 */
export interface Sport {
	id: string;
	label: string;
	emoji: string;
	/** SF Symbol for the iOS app. */
	symbol: string;
	game: string;
	solo?: boolean;
}

export const SPORTS: Sport[] = [
	{ id: 'soccer', label: 'Soccer', emoji: '⚽', symbol: 'soccerball', game: 'Game' },
	{ id: 'basketball', label: 'Basketball', emoji: '🏀', symbol: 'basketball', game: 'Game' },
	{ id: 'baseball', label: 'Baseball', emoji: '⚾', symbol: 'baseball', game: 'Game' },
	{ id: 'softball', label: 'Softball', emoji: '🥎', symbol: 'figure.softball', game: 'Game' },
	{ id: 'volleyball', label: 'Volleyball', emoji: '🏐', symbol: 'volleyball', game: 'Match' },
	{ id: 'football', label: 'Football', emoji: '🏈', symbol: 'football', game: 'Game' },
	{ id: 'flag-football', label: 'Flag football', emoji: '🏈', symbol: 'figure.american.football', game: 'Game' },
	{ id: 'hockey', label: 'Ice hockey', emoji: '🏒', symbol: 'hockey.puck', game: 'Game' },
	{ id: 'field-hockey', label: 'Field hockey', emoji: '🏑', symbol: 'figure.field.hockey', game: 'Game' },
	{ id: 'lacrosse', label: 'Lacrosse', emoji: '🥍', symbol: 'figure.lacrosse', game: 'Game' },
	{ id: 'rugby', label: 'Rugby', emoji: '🏉', symbol: 'figure.rugby', game: 'Match' },
	{ id: 'cricket', label: 'Cricket', emoji: '🏏', symbol: 'cricket.ball', game: 'Match' },
	{ id: 'water-polo', label: 'Water polo', emoji: '🤽', symbol: 'figure.waterpolo', game: 'Game' },
	{ id: 'ultimate', label: 'Ultimate', emoji: '🥏', symbol: 'figure.disc.sports', game: 'Game' },
	{ id: 'handball', label: 'Handball', emoji: '🤾', symbol: 'figure.handball', game: 'Match' },
	{ id: 'futsal', label: 'Futsal', emoji: '⚽', symbol: 'figure.indoor.soccer', game: 'Game' },
	{ id: 'swimming', label: 'Swimming', emoji: '🏊', symbol: 'figure.pool.swim', game: 'Meet', solo: true },
	{ id: 'diving', label: 'Diving', emoji: '🤿', symbol: 'figure.pool.swim', game: 'Meet', solo: true },
	{ id: 'track', label: 'Track & field', emoji: '🏃', symbol: 'figure.track.and.field', game: 'Meet', solo: true },
	{ id: 'cross-country', label: 'Cross country', emoji: '🏃', symbol: 'figure.run', game: 'Meet', solo: true },
	{ id: 'tennis', label: 'Tennis', emoji: '🎾', symbol: 'figure.tennis', game: 'Match', solo: true },
	{ id: 'pickleball', label: 'Pickleball', emoji: '🏓', symbol: 'figure.pickleball', game: 'Match', solo: true },
	{ id: 'table-tennis', label: 'Table tennis', emoji: '🏓', symbol: 'figure.table.tennis', game: 'Match', solo: true },
	{ id: 'badminton', label: 'Badminton', emoji: '🏸', symbol: 'figure.badminton', game: 'Match', solo: true },
	{ id: 'golf', label: 'Golf', emoji: '⛳', symbol: 'figure.golf', game: 'Tournament', solo: true },
	{ id: 'gymnastics', label: 'Gymnastics', emoji: '🤸', symbol: 'figure.gymnastics', game: 'Meet', solo: true },
	{ id: 'cheer', label: 'Cheer', emoji: '📣', symbol: 'megaphone', game: 'Competition' },
	{ id: 'dance', label: 'Dance', emoji: '💃', symbol: 'figure.dance', game: 'Competition' },
	{ id: 'wrestling', label: 'Wrestling', emoji: '🤼', symbol: 'figure.wrestling', game: 'Meet', solo: true },
	{ id: 'martial-arts', label: 'Martial arts', emoji: '🥋', symbol: 'figure.martial.arts', game: 'Tournament', solo: true },
	{ id: 'fencing', label: 'Fencing', emoji: '🤺', symbol: 'figure.fencing', game: 'Tournament', solo: true },
	{ id: 'rowing', label: 'Rowing', emoji: '🚣', symbol: 'figure.rower', game: 'Regatta' },
	{ id: 'cycling', label: 'Cycling', emoji: '🚴', symbol: 'figure.outdoor.cycle', game: 'Race', solo: true },
	{ id: 'skiing', label: 'Skiing', emoji: '⛷️', symbol: 'figure.skiing.downhill', game: 'Race', solo: true },
	{ id: 'figure-skating', label: 'Figure skating', emoji: '⛸️', symbol: 'figure.skating', game: 'Competition', solo: true },
	{ id: 'climbing', label: 'Climbing', emoji: '🧗', symbol: 'figure.climbing', game: 'Competition', solo: true },
	{ id: 'equestrian', label: 'Equestrian', emoji: '🏇', symbol: 'figure.equestrian.sports', game: 'Show', solo: true },
	{ id: 'bowling', label: 'Bowling', emoji: '🎳', symbol: 'figure.bowling', game: 'Match' },
	{ id: 'esports', label: 'Esports', emoji: '🎮', symbol: 'gamecontroller', game: 'Match' }
];

const BY_ID = new Map(SPORTS.map((s) => [s.id, s]));

/** The catalogue entry, or a generic one for a sport typed by hand. */
export function sport(id: string | null | undefined): Sport {
	const known = id ? BY_ID.get(id) : undefined;
	if (known) return known;
	const label = id ? id.charAt(0).toUpperCase() + id.slice(1).replace(/-/g, ' ') : 'Sport';
	return { id: id ?? 'other', label, emoji: '🏅', symbol: 'sportscourt', game: 'Game' };
}

/** A sport id from what someone typed or picked: "Track & Field" → "track". */
export function sportId(input: string): string {
	const s = input.trim().toLowerCase();
	const hit = SPORTS.find((x) => x.id === s || x.label.toLowerCase() === s);
	return hit?.id ?? s.replace(/\s+/g, ' ').slice(0, 40);
}

export const LEVELS = [
	{ id: 'rec', label: 'Rec', hint: 'Community league: everyone plays, no tryouts' },
	{ id: 'club', label: 'Club', hint: 'Competitive or travel, usually with tryouts' },
	{ id: 'school', label: 'School', hint: 'A school or after-school team' },
	{ id: 'adult', label: 'Adult', hint: 'Grown-ups league' }
] as const;
export type Level = (typeof LEVELS)[number]['id'];

export const GENDERS = [
	{ id: 'coed', label: 'Coed' },
	{ id: 'girls', label: 'Girls' },
	{ id: 'boys', label: 'Boys' }
] as const;
export type Gender = (typeof GENDERS)[number]['id'];

/** What a scorekeeper can tap during a game, by sport. `points` adds to the score. */
const STAT_KINDS: Record<string, { id: string; label: string; points: number }[]> = {
	soccer: [
		{ id: 'goal', label: 'Goal', points: 1 },
		{ id: 'assist', label: 'Assist', points: 0 },
		{ id: 'shot', label: 'Shot', points: 0 },
		{ id: 'save', label: 'Save', points: 0 },
		{ id: 'yellow', label: 'Yellow card', points: 0 },
		{ id: 'red', label: 'Red card', points: 0 }
	],
	basketball: [
		{ id: 'pts2', label: '2 pointer', points: 2 },
		{ id: 'pts3', label: '3 pointer', points: 3 },
		{ id: 'ft', label: 'Free throw', points: 1 },
		{ id: 'reb', label: 'Rebound', points: 0 },
		{ id: 'ast', label: 'Assist', points: 0 },
		{ id: 'stl', label: 'Steal', points: 0 },
		{ id: 'blk', label: 'Block', points: 0 },
		{ id: 'foul', label: 'Foul', points: 0 }
	],
	baseball: [
		{ id: 'run', label: 'Run', points: 1 },
		{ id: 'hit', label: 'Hit', points: 0 },
		{ id: 'rbi', label: 'RBI', points: 0 },
		{ id: 'hr', label: 'Home run', points: 0 },
		{ id: 'bb', label: 'Walk', points: 0 },
		{ id: 'k', label: 'Strikeout (pitching)', points: 0 }
	],
	volleyball: [
		{ id: 'kill', label: 'Kill', points: 1 },
		{ id: 'ace', label: 'Ace', points: 1 },
		{ id: 'block', label: 'Block', points: 1 },
		{ id: 'opp_err', label: 'Opponent error', points: 1 },
		{ id: 'dig', label: 'Dig', points: 0 },
		{ id: 'set_ast', label: 'Assist', points: 0 }
	],
	football: [
		{ id: 'td', label: 'Touchdown', points: 6 },
		{ id: 'fg', label: 'Field goal', points: 3 },
		{ id: 'pat', label: 'Extra point', points: 1 },
		{ id: 'two', label: '2-point conversion', points: 2 },
		{ id: 'safety', label: 'Safety', points: 2 },
		{ id: 'tackle', label: 'Tackle', points: 0 },
		{ id: 'int', label: 'Interception', points: 0 }
	],
	hockey: [
		{ id: 'goal', label: 'Goal', points: 1 },
		{ id: 'assist', label: 'Assist', points: 0 },
		{ id: 'shot', label: 'Shot', points: 0 },
		{ id: 'save', label: 'Save', points: 0 },
		{ id: 'pim', label: 'Penalty', points: 0 }
	]
};
STAT_KINDS.softball = STAT_KINDS.baseball;
STAT_KINDS['flag-football'] = STAT_KINDS.football;
STAT_KINDS.futsal = STAT_KINDS.soccer;
STAT_KINDS['field-hockey'] = STAT_KINDS.hockey;
STAT_KINDS.lacrosse = STAT_KINDS.hockey;
STAT_KINDS['water-polo'] = STAT_KINDS.hockey;
STAT_KINDS.handball = STAT_KINDS.hockey;

export function statKinds(sportId: string) {
	return STAT_KINDS[sportId] ?? [
		{ id: 'point', label: 'Score', points: 1 },
		{ id: 'assist', label: 'Assist', points: 0 }
	];
}

/** The parts of a game, for the scorekeeper's period picker. */
export function periods(sportId: string): string[] {
	switch (sportId) {
		case 'basketball':
		case 'football':
		case 'flag-football':
			return ['Q1', 'Q2', 'Q3', 'Q4', 'OT'];
		case 'baseball':
		case 'softball':
			return ['1st', '2nd', '3rd', '4th', '5th', '6th', '7th', '8th', '9th', 'Extra'];
		case 'volleyball':
			return ['Set 1', 'Set 2', 'Set 3', 'Set 4', 'Set 5'];
		case 'hockey':
		case 'lacrosse':
			return ['P1', 'P2', 'P3', 'OT'];
		default:
			return ['1st half', '2nd half', 'OT'];
	}
}
