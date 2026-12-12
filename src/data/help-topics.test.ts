import { describe, expect, it } from 'vitest';
import { HELP_TOPICS } from './help-topics';

const VALID_SECTIONS = ['overview', 'calendar', 'national-team', 'participants', 'contests', 'regions', 'people', 'finance', 'events', 'archive'];

describe('help topic catalog', () => {
  it('contains unique topic identifiers and complete readable content', () => {
    const ids = HELP_TOPICS.map((topic) => topic.id);
    expect(new Set(ids).size).toBe(ids.length);

    for (const topic of HELP_TOPICS) {
      expect(topic.title.trim()).not.toBe('');
      expect(topic.category.trim()).not.toBe('');
      expect(topic.kicker.trim()).not.toBe('');
      expect(topic.summary.trim()).not.toBe('');
      expect(topic.paragraphs.length).toBeGreaterThan(0);
      expect(topic.paragraphs.every((paragraph) => paragraph.trim().length > 0)).toBe(true);
      expect(topic.bullets.length).toBeGreaterThan(0);
      expect(topic.bullets.every((bullet) => bullet.trim().length > 0)).toBe(true);
    }
  });

  it('only links to supported workspace sections', () => {
    for (const topic of HELP_TOPICS) {
      if (topic.section) expect(VALID_SECTIONS).toContain(topic.section);
    }
  });

  it('covers the currently shipped player-facing modules', () => {
    expect(HELP_TOPICS.map((topic) => topic.id)).toEqual([
      'getting-started',
      'overview',
      'contests',
      'people',
      'regional-network',
      'finance',
      'events',
      'time',
      'season-calendar',
      'participant-eligibility',
      'archive',
      'national-team'
    ]);
  });
});
