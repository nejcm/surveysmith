import { describe, expect, test } from 'bun:test';
import { createSurvey, type SurveyDefinition } from '@surveysmith/core';
import { readHiddenFields, sanitizeHidden } from '../src/query';
import { renderSurvey } from '../src/render';
import { attr, byClass } from './tree';

const def: SurveyDefinition = {
  schemaVersion: 1,
  id: 'hidden-query',
  title: 'Hidden query',
  hidden: [{ id: 'src', values: ['web', 'email'] }, { id: 'campaign' }],
  sections: [{ id: 's', questions: [{ id: 'q', type: 'text', title: 'Q' }] }],
};

describe('hidden fields from the query string', () => {
  test('reads declared allowed hidden fields and ignores invalid or undeclared values', () => {
    expect(readHiddenFields(def, '?src=web&campaign=spring%20sale&other=x')).toEqual({
      src: 'web',
      campaign: 'spring sale',
    });
    expect(readHiddenFields(def, '?src=bogus')).toEqual({});
    expect(readHiddenFields(def, '?src=&campaign=')).toEqual({});
    expect(readHiddenFields(def, '?unknown=value')).toEqual({});
    expect(readHiddenFields(def, '')).toEqual({});
    expect(readHiddenFields(def, 'src=email')).toEqual({ src: 'email' });
    expect(readHiddenFields(def, '?src=bogus&src=email')).toEqual({ src: 'email' });
    expect(readHiddenFields(def, '?src=web&src=email')).toEqual({ src: 'web' });
  });

  test('merges page-supplied hidden values over query values and sanitizes both', () => {
    expect(readHiddenFields(def, '?src=web&campaign=query', { src: 'email', campaign: 'page' })).toEqual({
      src: 'email',
      campaign: 'page',
    });
    expect(readHiddenFields(def, '?src=web', { src: 'bogus' })).toEqual({ src: 'web' });
    expect(readHiddenFields(def, '?src=web', { ghost: 'x' })).toEqual({ src: 'web' });
    expect(readHiddenFields(def, '?campaign=q', { campaign: '' })).toEqual({ campaign: 'q' });
  });

  test('sanitizeHidden keeps declared open-ended and allowed values only', () => {
    expect(
      sanitizeHidden(def, {
        src: 'email',
        campaign: 'c',
        ghost: 'x',
      }),
    ).toEqual({ src: 'email', campaign: 'c' });
    expect(sanitizeHidden(def, { src: 'bogus', campaign: '' })).toEqual({});
    const proto = JSON.parse('{"__proto__":"polluted"}') as Record<string, string>;
    expect(sanitizeHidden(def, proto)).toEqual({});
    expect(({} as Record<string, unknown>).polluted).toBeUndefined();
    expect(Object.prototype).not.toHaveProperty('polluted');
  });

  test('disallowed explicit hidden values match core across query sanitization and renderSurvey', () => {
    const gatedDef: SurveyDefinition = {
      schemaVersion: 1,
      id: 'hidden-parity',
      title: 'Hidden parity',
      hidden: [{ id: 'src', values: ['web', 'email'] }, { id: 'campaign' }],
      sections: [
        {
          id: 's',
          questions: [
            { id: 'always', type: 'text', title: 'Always' },
            {
              id: 'gated',
              type: 'text',
              title: 'Gated',
              visibleIf: { q: 'hidden.src', answered: true },
            },
          ],
        },
      ],
    };
    const explicit = { src: 'bogus', campaign: 'spring' };
    const fromQuery = readHiddenFields(gatedDef, '', explicit);
    const sanitized = sanitizeHidden(gatedDef, explicit);
    const directSurvey = createSurvey(gatedDef, { hidden: explicit });
    const mountPathSurvey = createSurvey(gatedDef, { hidden: fromQuery });

    expect(directSurvey.getState().hidden).toEqual({ campaign: 'spring' });
    expect(fromQuery).toEqual(directSurvey.getState().hidden);
    expect(sanitized).toEqual(directSurvey.getState().hidden);

    const directTree = renderSurvey({ def: gatedDef, state: directSurvey.getState() });
    const mountPathTree = renderSurvey({ def: gatedDef, state: mountPathSurvey.getState() });
    expect(byClass(directTree, 'sv-question').map((node) => attr(node, 'data-sv-id'))).toEqual(['always']);
    expect(byClass(mountPathTree, 'sv-question').map((node) => attr(node, 'data-sv-id'))).toEqual(['always']);
  });
});
