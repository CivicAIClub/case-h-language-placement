// Original demonstration material. These prompts are not a placement test or rubric.
const MAX_ANSWER_CHARACTERS = 4000;
const TASK_NOTE = 'Original, invented practice material for teacher review. Task labels are not validated proficiency or course placement standards. No automatic grading is performed.';

export const WRITTEN_TASKS = Object.freeze([
  Object.freeze({
    id: 'beginner',
    title: 'Una tarde en la biblioteca',
    level: 'Beginning practice',
    passage: 'La biblioteca del barrio abre a las tres de la tarde. Ana va los martes con su amigo Luis. Ana lee cuentos y Luis busca libros sobre plantas. En la biblioteca hay mesas grandes y una sala pequeña para hablar. A las cuatro, los dos estudian en esa sala. Antes de salir, Ana devuelve un libro.',
    readingPrompt: '¿Qué busca Luis en la biblioteca? ¿Dónde estudian Ana y Luis a las cuatro? Responde en español usando la información del texto.',
    writingPrompt: 'Imagina una tarde en una biblioteca o en un club. Escribe de tres a cinco frases en español sobre quién está allí, qué hacen las personas y qué te gusta del lugar. Puedes inventar todos los detalles.',
    note: TASK_NOTE
  }),
  Object.freeze({
    id: 'intermediate',
    title: 'Un cambio en el jardín',
    level: 'Intermediate practice',
    passage: 'El sábado, el club del jardín organizó una mañana de trabajo. Cuando llegaron los participantes, llovía y el suelo estaba muy mojado. Por eso, dejaron las herramientas fuera y entraron en una sala. Allí dibujaron un plan para el jardín y prepararon carteles con los nombres de las plantas. Después salió el sol, pero decidieron esperar hasta el domingo para plantar. El próximo sábado van a invitar a sus vecinos a conocer el jardín.',
    readingPrompt: '¿Por qué cambiaron los participantes su plan del sábado? Explica qué hicieron en lugar de plantar y qué van a hacer el próximo sábado. Responde en español con detalles del texto.',
    writingPrompt: 'Imagina que una actividad de un club no salió como esperabas. Escribe un párrafo en español: describe cómo era la situación, cuenta qué pasó y explica qué harás la próxima vez. Puedes inventar la actividad y las personas.',
    note: TASK_NOTE
  }),
  Object.freeze({
    id: 'strong',
    title: 'Una sala para todos',
    level: 'More complex practice',
    passage: 'La biblioteca tiene una sala libre y dos grupos quieren usarla los viernes. El club de lectura necesita un lugar tranquilo; el club de música busca un espacio donde pueda practicar. La directora propone que cada grupo use la sala dos viernes al mes. Algunas personas creen que ese acuerdo es justo. Otras temen que los grupos pierdan la costumbre de reunirse cada semana. Si hubiera otra sala disponible, sería más fácil organizar el horario. Por ahora, la directora pide que ambos clubes prueben el acuerdo durante un mes y expliquen después qué ha funcionado. Espera que encuentren una solución sin excluir a nadie.',
    readingPrompt: 'Explica en español la propuesta de la directora y una ventaja o dificultad que menciona el texto. ¿Qué información debería recoger la biblioteca durante el mes de prueba para decidir si continúa el acuerdo? Distingue los datos del texto de tu propia propuesta.',
    writingPrompt: 'Imagina que formas parte de uno de estos clubes. Escribe un mensaje en español a la directora: explica tu opinión, recomienda qué debería hacer la biblioteca y describe qué cambiarías si hubiera más espacio. Justifica tu propuesta y considera una necesidad del otro club.',
    note: TASK_NOTE
  })
]);

export function getWrittenTask(id) {
  return typeof id === 'string' ? WRITTEN_TASKS.find(task => task.id === id) || null : null;
}

function exceedsCharacterLimit(value) {
  let length = 0;
  // Count Unicode code points without splitting surrogate pairs or copying large input.
  for (const ignored of value) {
    if (++length > MAX_ANSWER_CHARACTERS) return true;
  }
  return false;
}

function responseErrors(value, label, required) {
  if (typeof value !== 'string') return [`${label} response must be text.`];
  if (exceedsCharacterLimit(value)) return [`${label} response must be 4,000 characters or fewer.`];
  if (required && !value.trim()) {
    return [label === 'Reading'
      ? 'Add a response to the reading question before submitting.'
      : 'Add a writing response before submitting.'];
  }
  return [];
}

/** Create a draft. The caller explicitly submits it after validation succeeds. */
export function createWrittenWork({ taskId, readingAnswer = '', writingAnswer = '' } = {}) {
  const task = getWrittenTask(taskId);
  if (!task) throw new RangeError('Choose a valid reading and writing task.');
  const errors = [
    ...responseErrors(readingAnswer, 'Reading', false),
    ...responseErrors(writingAnswer, 'Writing', false)
  ];
  if (errors.length) throw new TypeError(errors.join(' '));
  return {
    version: 1,
    taskId: task.id,
    taskSnapshot: Object.freeze({ ...task }),
    source: 'learner-authored',
    readingAnswer,
    writingAnswer,
    submittedAt: null
  };
}

/** Check completeness only: this never grades, changes a snapshot, or submits. */
export function validateWrittenSubmission(work) {
  if (!work || typeof work !== 'object' || Array.isArray(work)) {
    return ['Choose a valid reading and writing task and add both responses before submitting.'];
  }
  return [
    ...(getWrittenTask(work.taskId) ? [] : ['Choose a valid reading and writing task.']),
    ...responseErrors(work.readingAnswer, 'Reading', true),
    ...responseErrors(work.writingAnswer, 'Writing', true)
  ];
}
