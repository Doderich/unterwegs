import type { ActivityAnalysis } from '@/api/schemas';

import { filledFromFile, recordingSummary, recordingType } from '../activityFile';

/** v0.14 activities from a recording file (#36). */

it('takes GPX everywhere and the other recording formats on v0.14', () => {
  expect(recordingType('Lauf.GPX', false)).toBe('application/gpx+xml');
  expect(recordingType('Lauf.fit', false)).toBeNull();
  expect(recordingType('Lauf.fit', true)).toBe('application/vnd.ant.fit');
  expect(recordingType('Tour.kmz', true)).toBe('application/vnd.google-earth.kmz');
  expect(recordingType('Foto.jpg', true)).toBeNull();
});

const analysis: ActivityAnalysis = {
  format: 'fit',
  point_count: 4210,
  has_timestamps: true,
  values: {
    name: 'Morning Hike',
    sport_type: 'Hike',
    distance: 12_430,
    moving_time: '03:05:00',
    elevation_gain: 612.4,
    average_heart_rate: 127.6,
    max_heart_rate: 171,
  },
};

it('fills the form with what the file holds', () => {
  expect(filledFromFile(analysis)).toEqual({
    name: 'Morning Hike',
    sport: 'Hike',
    distance: '12.4',
    duration: '3:05',
    elevation: '612',
  });
  expect(filledFromFile({ values: {} })).toEqual({});
});

it('sums up the rest for the review', () => {
  expect(recordingSummary(analysis)).toBe('FIT · 4210 Punkte · Puls 128 (max. 171)');
});
