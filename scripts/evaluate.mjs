import { pathToFileURL } from 'node:url';
import { evaluateSuite, formatEvaluationReport } from '../src/evaluation.js';

/** Writes only to the supplied output streams. No network, files or credentials. */
export function runCli({args=[],evaluate=evaluateSuite,write=text=>process.stdout.write(text),writeError=text=>process.stderr.write(text)}={}) {
  if(args.some(arg=>arg!=='--json')||args.length>1) {
    writeError('Usage: node scripts/evaluate.mjs [--json]\n');
    return 2;
  }
  try {
    const run=evaluate();
    write(`${args.includes('--json')?JSON.stringify(run,null,2):formatEvaluationReport(run)}\n`);
    return run.automated.failed===0?0:1;
  } catch(error) {
    writeError(`Evaluation could not run: ${error instanceof Error?error.message:String(error)}\n`);
    return 1;
  }
}

if(process.argv[1]&&import.meta.url===pathToFileURL(process.argv[1]).href) {
  process.exitCode=runCli({args:process.argv.slice(2)});
}
