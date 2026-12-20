import { describe, expect, test } from 'bun:test';
import {
  createSurvey,
  hashDefinition,
  type Issue,
  type Question,
  type QuestionGrid,
  type QuestionMulti,
  type SurveyDefinition,
} from '@surveysmith/core';
import { SV_ATTR } from '../../dom/src/contract';
import { onChange } from '../../dom/src/events';
import { orderedOptions as domOrderedOptions } from '../../dom/src/render/helpers';
import { createControlHandlers } from '../src/handlers';

function withFakeDomGlobals<T>(run: (ctors: { Input: new (value: string) => HTMLInputElement }) => T): T {
  const globals = globalThis as Record<string, unknown>;
  const saved = {
    Element: globals.Element,
    HTMLInputElement: globals.HTMLInputElement,
    HTMLSelectElement: globals.HTMLSelectElement,
  };
  class FakeElement {
    hasAttribute(): boolean {
      return false;
    }
  }
  class FakeSelect extends FakeElement {
    tagName = 'SELECT';
  }
  class FakeInput extends FakeElement {
    type = 'checkbox';
    value: string;
    checked = false;
    host: unknown = null;
    rowHost: unknown = null;
    constructor(value: string) {
      super();
      this.value = value;
    }
    closest(selector: string): unknown {
      if (selector === `[${SV_ATTR.type}]`) return this.host;
      if (selector === `[${SV_ATTR.row}]`) return this.rowHost;
      return null;
    }
  }
  globals.Element = FakeElement;
  globals.HTMLInputElement = FakeInput;
  globals.HTMLSelectElement = FakeSelect;
  try {
    return run({ Input: FakeInput as unknown as new (value: string) => HTMLInputElement });
  } finally {
    if (saved.Element === undefined) delete globals.Element;
    else globals.Element = saved.Element;
    if (saved.HTMLInputElement === undefined) delete globals.HTMLInputElement;
    else globals.HTMLInputElement = saved.HTMLInputElement;
    if (saved.HTMLSelectElement === undefined) delete globals.HTMLSelectElement;
    else globals.HTMLSelectElement = saved.HTMLSelectElement;
  }
}

function runParityClicks(
  definition: SurveyDefinition,
  question: QuestionMulti,
  seed: string,
  clicks: readonly string[],
) {
  return withFakeDomGlobals(({ Input }) => {
    const domSurvey = createSurvey(definition, { seed });
    const reactSurvey = createSurvey(definition, { seed });
    const questionById = new Map<string, Question>([[question.id, question]]);
    const domRenderedValues = domOrderedOptions(question, domSurvey.getOptionOrder(question.id)).map(
      (option) => option.value,
    );
    if (question.other === true) domRenderedValues.push('other');

    const domInputs = domRenderedValues.map((value) => new Input(value));
    const questionHost = {
      getAttribute(name: string): string | null {
        if (name === SV_ATTR.id) return question.id;
        if (name === SV_ATTR.type) return question.type;
        return null;
      },
      querySelectorAll(selector: string): HTMLInputElement[] {
        return selector === 'input[type="checkbox"]' ? domInputs : [];
      },
    };
    for (const input of domInputs) {
      (input as unknown as { host: unknown }).host = questionHost;
    }
    const root = {
      contains: (node: unknown) => domInputs.includes(node as HTMLInputElement),
    } as unknown as HTMLElement;

    const handleDomChange = onChange(
      root,
      questionById,
      domSurvey,
      (id, value) => domSurvey.setAnswer(id, value),
      () => {},
      () => {},
    );
    const reactHandlers = createControlHandlers({
      survey: reactSurvey,
      definition,
      locale: undefined,
      cell: {
        root: { value: null },
        localErrors: { value: null as Record<string, Issue[]> | null },
      },
      applyAnswer: (action) => action(),
      clearDisplayedErrors: () => {},
      setRankingStatus: () => {},
      requestFocusId: () => {},
    });

    const history: unknown[] = [];
    for (const value of clicks) {
      const currentDom = domSurvey.getState().answers[question.id];
      const currentSet = new Set(Array.isArray(currentDom) ? (currentDom as string[]) : []);
      for (const input of domInputs) {
        input.checked = currentSet.has(input.value);
      }
      const domTarget = domInputs.find((input) => input.value === value);
      if (!domTarget) throw new Error(`missing DOM checkbox for ${value}`);
      domTarget.checked = !domTarget.checked;
      handleDomChange({ target: domTarget } as unknown as Event);

      const reactTarget = new Input(value);
      reactHandlers.controlChange(question, { currentTarget: reactTarget });

      const domAnswers = domSurvey.getState().answers;
      const reactAnswers = reactSurvey.getState().answers;
      expect(reactAnswers).toEqual(domAnswers);
      history.push(reactAnswers[question.id]);
    }
    return { domSurvey, reactSurvey, history };
  });
}

describe('multi-select answer order parity', () => {
  test('shuffled multi with other and exclusive matches DOM display order on every click', async () => {
    const question: QuestionMulti = {
      id: 'pick_many',
      type: 'multi',
      title: 'Pick any',
      shuffle: true,
      other: true,
      options: [
        { value: 'a', label: 'Alpha' },
        { value: 'b', label: 'Beta' },
        { value: 'c', label: 'Gamma' },
        { value: 'none', label: 'None', exclusive: true },
      ],
    };
    const definition: SurveyDefinition = {
      schemaVersion: 1,
      id: 'multi-parity',
      title: 'Multi parity',
      sections: [{ id: 's1', questions: [question] }],
    };

    const probe = createSurvey(definition, { seed: 'parity-seed-1' });
    const order = probe.getOptionOrder('pick_many');
    const nonExclusive = order.filter((value) => value !== 'none');
    expect(nonExclusive).toHaveLength(3);

    const clicks = [
      'other',
      nonExclusive[2]!,
      nonExclusive[0]!,
      nonExclusive[1]!,
      nonExclusive[1]!,
      'none',
      nonExclusive[2]!,
      'other',
      nonExclusive[0]!,
    ];

    const { domSurvey, reactSurvey, history } = runParityClicks(definition, question, 'parity-seed-1', clicks);

    expect(history).toEqual([
      ['other'],
      [nonExclusive[2]!, 'other'],
      [nonExclusive[0]!, nonExclusive[2]!, 'other'],
      [nonExclusive[0]!, nonExclusive[1]!, nonExclusive[2]!, 'other'],
      [nonExclusive[0]!, nonExclusive[2]!, 'other'],
      ['none'],
      [nonExclusive[2]!],
      [nonExclusive[2]!, 'other'],
      [nonExclusive[0]!, nonExclusive[2]!, 'other'],
    ]);

    domSurvey.setAnswer('pick_many.other', 'Custom');
    reactSurvey.setAnswer('pick_many.other', 'Custom');
    const hash = await hashDefinition(definition);
    const domSubmission = domSurvey.toSubmission(hash);
    const reactSubmission = reactSurvey.toSubmission(hash);
    expect(reactSubmission).toEqual(domSubmission);
    expect(reactSubmission.answers.pick_many).toEqual(
      ['a', 'b', 'c'].filter((value) => [nonExclusive[0], nonExclusive[2]].includes(value)).concat('other'),
    );
  });

  test('unshuffled multi keeps authored order and preserves an authored "other" option when other is disabled', () => {
    const question: QuestionMulti = {
      id: 'choices',
      type: 'multi',
      title: 'Choices',
      options: [
        { value: 'first', label: 'First' },
        { value: 'other', label: 'Literal other' },
        { value: 'last', label: 'Last' },
      ],
    };
    const definition: SurveyDefinition = {
      schemaVersion: 1,
      id: 'multi-authored-other',
      title: 'Multi authored other',
      sections: [{ id: 's1', questions: [question] }],
    };

    const { history } = runParityClicks(definition, question, 'fixed', ['last', 'other', 'first', 'other']);
    expect(history).toEqual([['last'], ['other', 'last'], ['first', 'other', 'last'], ['first', 'last']]);
  });

  test('multi-grid clicks in reverse column order match DOM column order in getState().answers', async () => {
    const question: QuestionGrid = {
      id: 'matrix',
      type: 'grid',
      title: 'Matrix',
      mode: 'multi',
      rows: [
        { value: 'r1', label: 'Row 1' },
        { value: 'r2', label: 'Row 2' },
      ],
      columns: [
        { value: 'c1', label: 'Col 1' },
        { value: 'c2', label: 'Col 2' },
        { value: 'c3', label: 'Col 3' },
      ],
    };
    const definition: SurveyDefinition = {
      schemaVersion: 1,
      id: 'multi-grid-parity',
      title: 'Multi grid parity',
      sections: [{ id: 's1', questions: [question] }],
    };

    const { domSurvey, reactSurvey, history } = withFakeDomGlobals(({ Input }) => {
      const domInstance = createSurvey(definition);
      const reactInstance = createSurvey(definition);
      const questionById = new Map<string, Question>([[question.id, question]]);
      const questionHost = {
        getAttribute(name: string): string | null {
          if (name === SV_ATTR.id) return question.id;
          if (name === SV_ATTR.type) return question.type;
          return null;
        },
      };
      const rowHosts = new Map(
        question.rows.map((row) => [
          row.value,
          { getAttribute: (name: string) => (name === SV_ATTR.row ? row.value : null) },
        ]),
      );
      const domInputs = new Map<string, HTMLInputElement>();
      for (const row of question.rows) {
        for (const col of question.columns) {
          const input = new Input(col.value);
          (input as unknown as { host: unknown; rowHost: unknown }).host = questionHost;
          (input as unknown as { host: unknown; rowHost: unknown }).rowHost = rowHosts.get(row.value);
          domInputs.set(`${row.value}:${col.value}`, input);
        }
      }
      const allDomInputs = [...domInputs.values()];
      const root = {
        contains: (node: unknown) => allDomInputs.includes(node as HTMLInputElement),
      } as unknown as HTMLElement;

      const handleDomChange = onChange(
        root,
        questionById,
        domInstance,
        (id, value) => domInstance.setAnswer(id, value),
        () => {},
        () => {},
      );
      const reactHandlers = createControlHandlers({
        survey: reactInstance,
        definition,
        locale: undefined,
        cell: {
          root: { value: null },
          localErrors: { value: null as Record<string, Issue[]> | null },
        },
        applyAnswer: (action) => action(),
        clearDisplayedErrors: () => {},
        setRankingStatus: () => {},
        requestFocusId: () => {},
      });

      const clicks: Array<[string, string]> = [
        ['r1', 'c3'],
        ['r1', 'c1'],
        ['r2', 'c2'],
        ['r1', 'c1'],
        ['r1', 'c2'],
        ['r2', 'c2'],
      ];
      const states: unknown[] = [];
      for (const [rowValue, colValue] of clicks) {
        const domTarget = domInputs.get(`${rowValue}:${colValue}`)!;
        domTarget.checked = !domTarget.checked;
        handleDomChange({ target: domTarget } as unknown as Event);

        const reactTarget = new Input(colValue);
        (reactTarget as unknown as { rowHost: unknown }).rowHost = rowHosts.get(rowValue);
        reactHandlers.controlChange(question, { currentTarget: reactTarget });

        const domAnswers = domInstance.getState().answers;
        const reactAnswers = reactInstance.getState().answers;
        expect(reactAnswers).toEqual(domAnswers);
        states.push(reactAnswers[question.id]);
      }
      return { domSurvey: domInstance, reactSurvey: reactInstance, history: states };
    });

    expect(history).toEqual([
      { r1: ['c3'] },
      { r1: ['c1', 'c3'] },
      { r1: ['c1', 'c3'], r2: ['c2'] },
      { r1: ['c3'], r2: ['c2'] },
      { r1: ['c2', 'c3'], r2: ['c2'] },
      { r1: ['c2', 'c3'] },
    ]);

    const hash = await hashDefinition(definition);
    expect(reactSurvey.toSubmission(hash)).toEqual(domSurvey.toSubmission(hash));
  });
});
