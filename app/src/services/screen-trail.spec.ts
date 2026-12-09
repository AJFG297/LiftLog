import { currentScreenTrail, recordScreen, resetScreenTrail } from '@/services/screen-trail';
import { beforeEach, describe, expect, it } from 'vitest';

describe('screen trail', () => {
  beforeEach(() => resetScreenTrail());

  it('reports the last screen and the ones before it, oldest first', () => {
    recordScreen('/');
    recordScreen('/routines');
    recordScreen('/settings');
    expect(currentScreenTrail()).toEqual({ screen: '/settings', previousScreens: ['/', '/routines'] });
  });

  it('ignores the feedback sheet and repeats of the same screen', () => {
    recordScreen('/stats');
    recordScreen('/stats');
    recordScreen('/feedback');
    expect(currentScreenTrail()).toEqual({ screen: '/stats', previousScreens: [] });
  });

  it('keeps only the most recent five', () => {
    ['/a', '/b', '/c', '/d', '/e', '/f'].forEach(recordScreen);
    expect(currentScreenTrail()).toEqual({ screen: '/f', previousScreens: ['/b', '/c', '/d', '/e'] });
  });

  it('has no screen before anything is shown', () => {
    expect(currentScreenTrail()).toEqual({ screen: undefined, previousScreens: [] });
  });
});
