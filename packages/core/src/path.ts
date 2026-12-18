import type { SurveyDefinition } from './types.generated';
import type { Answers, HiddenValues, Page, QuestionType, ResolvedPath } from './types';
import { evaluate, type EvaluationContext } from './condition';
import { indexDefinition } from './references';

export function resolvePath(
  def: SurveyDefinition,
  answers: Answers,
  hidden: HiddenValues = {},
  types?: readonly QuestionType[],
): ResolvedPath {
  const index = indexDefinition(def);
  const visible = new Set<string>();
  const sections: string[] = [];
  let current = 0;
  let visits = 0;
  let end: 'complete' | 'screen-out' = 'complete';

  while (current < def.sections.length) {
    if (visits === def.sections.length) {
      throw new Error('resolvePath: section visit limit exceeded');
    }
    visits += 1;
    const section = def.sections[current]!;
    const context: EvaluationContext = { def, answers, hidden, visible, types, index };
    if (section.visibleIf !== undefined && !evaluate(section.visibleIf, context)) {
      current += 1;
      continue;
    }
    sections.push(section.id);
    for (const question of section.questions) {
      if (question.visibleIf === undefined || evaluate(question.visibleIf, context)) {
        visible.add(question.id);
      }
    }

    let jumped = false;
    for (const rule of section.next ?? []) {
      if (rule.if !== undefined && !evaluate(rule.if, context)) continue;
      if (rule.goto !== undefined) {
        const targetIndex = index.sectionsById.get(rule.goto)?.index;
        if (targetIndex === undefined) throw new Error('resolvePath: unknown section');
        current = targetIndex;
        jumped = true;
        break;
      }
      if (rule.end !== undefined) {
        end = rule.end;
        return { sections, visible, end };
      }
    }
    if (!jumped) current += 1;
  }

  return { sections, visible, end };
}

function addsQuestion(page: Page): boolean {
  return page.questions.length > 0;
}

export function cutPages(def: SurveyDefinition, path: ResolvedPath): Page[] {
  const index = indexDefinition(def);
  const pages: Page[] = [];
  let run: Page | null = null;

  const flushRun = (): void => {
    if (run && addsQuestion(run)) pages.push(run);
    run = null;
  };

  for (const sectionId of path.sections) {
    const entry = index.sectionsById.get(sectionId);
    if (!entry) continue;
    const section = entry.section;
    const visibleQuestions = section.questions.filter((question) => path.visible.has(question.id));
    const mode = section.pagination ?? def.pagination ?? 'single-page';

    if (mode === 'single-page') {
      run ??= { sections: [], questions: [] };
      if (visibleQuestions.length === 0) continue;
      run.sections.push(section.id);
      for (const question of visibleQuestions) run.questions.push(question.id);
      continue;
    }

    flushRun();
    if (visibleQuestions.length === 0) continue;

    if (mode === 'section') {
      pages.push({ sections: [section.id], questions: visibleQuestions.map((question) => question.id) });
      continue;
    }

    let pendingInfo: string[] = [];
    for (const question of visibleQuestions) {
      if (question.type === 'info') {
        pendingInfo.push(question.id);
        continue;
      }
      pages.push({ sections: [section.id], questions: [...pendingInfo, question.id] });
      pendingInfo = [];
    }
    for (const infoId of pendingInfo) {
      pages.push({ sections: [section.id], questions: [infoId] });
    }
  }

  flushRun();
  return pages;
}
