const RELATIVE_IMPORT = /from\s+['"](\.\/[^'"]+)['"]/g;

function relativeImports(code: string): string[] {
  const imports: string[] = [];
  for (const match of code.matchAll(RELATIVE_IMPORT)) {
    const specifier = match[1];
    if (specifier !== undefined) imports.push(specifier);
  }
  return imports;
}

export function sharedCoreChunks(agentCode: string, indexCode: string): string[] {
  const indexImports = new Set(relativeImports(indexCode));
  return [...new Set(relativeImports(agentCode))].filter((specifier) => indexImports.has(specifier)).toSorted();
}

export function assertSharedCoreSplit(agentCode: string, indexCode: string): void {
  if (sharedCoreChunks(agentCode, indexCode).length === 0) {
    throw new Error('surveysmith: core build must split shared chunks between core main and core/agent');
  }
}
