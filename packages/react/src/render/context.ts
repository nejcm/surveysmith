import type { ComponentType, FormEvent, MouseEvent } from 'react';
import type { Issue, Question, QuestionType } from '@nejcm/surveysmith-core';
import type { HeadingTag, RenderableQuestion, SV_ATTR } from '@nejcm/surveysmith-core/adapter';
import type { RenderInput } from './shared.js';

export type RendererContext = {
  question: Omit<Question, 'type'> & { type: string };
  value: unknown;
  setAnswer(value: unknown): void;
  errors: readonly Issue[];
  prefilled: boolean;
  controlProps: {
    id: string;
    [SV_ATTR.prefilled]?: 'true';
    'aria-required'?: 'true';
    'aria-invalid'?: 'true';
    'aria-describedby'?: string;
  };
};

export type Renderer = ComponentType<RendererContext>;

export type ControlElement = HTMLInputElement | HTMLTextAreaElement | HTMLSelectElement;

export type SurveyHandlers = {
  setAnswer(id: string, value: unknown): void;
  otherInput(questionId: string, value: string): void;
  controlInput(question: Question, event: { currentTarget: HTMLInputElement | HTMLTextAreaElement }): void;
  controlChange(question: Question, event: { currentTarget: ControlElement }): void;
  controlKeyUp(question: Question, event: { currentTarget: HTMLInputElement }): void;
  controlWheel(question: Question, event: { currentTarget: HTMLInputElement }): void;
  rankMove(question: Question, value: string, direction: 'up' | 'down'): void;
  summaryClick(targetId: string, event: MouseEvent<HTMLAnchorElement>): void;
  formSubmit(event: FormEvent<HTMLFormElement>): void;
  goBack(): void;
  retry(): void;
  motionToggle(checked: boolean): void;
};

export type RenderContext = {
  renderers?: Readonly<Record<string, Renderer>>;
  types?: readonly QuestionType[];
  input: RenderInput;
  handlers: SurveyHandlers;
};

export type QuestionRendererProps<Q extends RenderableQuestion = RenderableQuestion> = {
  question: Q;
  headingTag: HeadingTag;
  ctx: RenderContext;
};
