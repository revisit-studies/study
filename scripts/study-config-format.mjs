import path from 'node:path';
import { isMap, parseDocument } from 'yaml';

export function formatConfig(file, source) {
  try {
    JSON.parse(source);
  } catch (error) {
    const relative = file.split(path.sep).join('/');
    if (!/^public\/(?!libraries\/)(?:.*\/)?(?:.*-)?config\.json$/i.test(relative)) {
      throw new Error(`Cannot format ${file}: ${error.message}`);
    }
    // The study parser also accepts YAML. Keep its comments, anchors and scalar types.
    const doc = parseDocument(source);
    if (doc.errors.length || !isMap(doc.contents)) {
      throw new Error(`Cannot format ${file}: ${doc.errors[0]?.message ?? 'expected a study config object'}`);
    }
    return doc.toString();
  }

  // Only replace whitespace. Reserializing a JS object can round numbers, reorder
  // integer keys, or discard duplicate keys before the study parser sees them.
  const tokens = source.match(/"(?:\\[\s\S]|[^"\\])*"|[{}\[\],:]|[^\s{}\[\],:"]+/gu);
  let depth = 0;
  let output = '';
  for (const [index, token] of tokens.entries()) {
    const previous = tokens[index - 1];
    const closes = token === '}' || token === ']';
    const afterOpen = previous === '{' || previous === '[';
    if (closes) depth -= 1;
    if ((closes && !afterOpen) || (!closes && afterOpen) || previous === ',') {
      output += '\n' + '  '.repeat(depth);
    }
    output += token === ':' ? ': ' : token;
    if (token === '{' || token === '[') depth += 1;
  }
  return output + '\n';
}
