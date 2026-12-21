import { hashDefinition } from '@nejcm/surveysmith-core';
import type { Submission, SurveyDefinition } from '@nejcm/surveysmith-core';
import { createSubmitHandler } from '../src/index';
import type { SubmitContext, SubmitHandler, SubmitHandlerOptions } from '../src/index';

const testDefinition: SurveyDefinition = {
  schemaVersion: 1,
  id: 'server-test',
  title: 'Server test',
  hidden: [{ id: 'src', values: ['web', 'email'] }],
  sections: [
    {
      id: 'main',
      questions: [
        {
          id: 'choice',
          type: 'single',
          title: 'Choice',
          required: true,
          other: true,
          options: [
            { value: 'a', label: 'A' },
            { value: 'b', label: 'B' },
          ],
        },
        {
          id: 'multi',
          type: 'multi',
          title: 'Multi',
          required: true,
          other: true,
          options: [
            { value: 'x', label: 'X' },
            { value: 'y', label: 'Y' },
            { value: 'none', label: 'None', exclusive: true },
          ],
        },
        { id: 'note', type: 'text', title: 'Note', required: true, maxLength: 20 },
      ],
    },
    {
      id: 'extra',
      visibleIf: { not: { q: 'choice', eq: 'a' } },
      questions: [
        {
          id: 'follow',
          type: 'single',
          title: 'Follow',
          required: true,
          options: [{ value: 'yes', label: 'Yes' }],
        },
      ],
    },
  ],
};

export type TestBody = {
  schemaVersion: number;
  surveyId: string;
  definitionHash: string;
  answers: Record<string, unknown>;
  hidden: Record<string, unknown>;
  meta: Record<string, unknown>;
};

export function baseBody(hash: string): TestBody {
  return {
    schemaVersion: 1,
    surveyId: 'server-test',
    definitionHash: hash,
    answers: { choice: 'a', multi: ['x'], note: 'hello' },
    hidden: { src: 'web' },
    meta: { outcome: 'complete', prefilled: {}, client: {} },
  };
}

export function postRequest(body: unknown, headers: Record<string, string> = {}): Request {
  const payload = typeof body === 'string' ? body : JSON.stringify(body);
  return new Request('http://localhost/submit', {
    method: 'POST',
    headers: { 'content-type': 'application/json', ...headers },
    body: payload,
  });
}

export function streamedPostRequest(chunks: Uint8Array[], headers: Record<string, string> = {}): Request {
  const stream = new ReadableStream<Uint8Array>({
    start(controller) {
      for (const chunk of chunks) controller.enqueue(chunk);
      controller.close();
    },
  });
  const init = {
    method: 'POST',
    headers: { 'content-type': 'application/json', ...headers },
    body: stream,
    duplex: 'half',
  } as RequestInit & { duplex: 'half' };
  return new Request('http://localhost/submit', init);
}

export type TestHandler = {
  handler: SubmitHandler;
  hash: string;
  calls: { submission: Submission; context: SubmitContext }[];
};

export async function makeTestHandler(
  overrides: Partial<Omit<SubmitHandlerOptions, 'onSubmit'>> & {
    onSubmit?: SubmitHandlerOptions['onSubmit'];
  } = {},
): Promise<TestHandler> {
  const hash = await hashDefinition(testDefinition);
  const calls: { submission: Submission; context: SubmitContext }[] = [];
  const onSubmit: SubmitHandlerOptions['onSubmit'] =
    overrides.onSubmit ??
    ((submission, context) => {
      calls.push({ submission, context });
    });
  const handler = createSubmitHandler(testDefinition, { ...overrides, onSubmit });
  return { handler, hash, calls };
}
