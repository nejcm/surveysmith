import type { FormEvent, MouseEvent } from 'react';
import type { Question } from '@surveysmith/core';
import type { HeadingTag, RenderInput, RenderableQuestion } from './shared.js';

export type ControlElement = HTMLInputElement | HTMLTextAreaElement | HTMLSelectElement;

export type SurveyHandlers = {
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
  input: RenderInput;
  handlers: SurveyHandlers;
};

export type QuestionRendererProps<Q extends RenderableQuestion = RenderableQuestion> = {
  question: Q;
  headingTag: HeadingTag;
  ctx: RenderContext;
};
