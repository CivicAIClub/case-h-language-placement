import {PROMPTS} from './examples.js';

export const PACKET_VERSION='2026-12-02.1';
const turn=(promptId,answer)=>{
  const prompt=PROMPTS.find(item=>item.id===promptId);
  return {promptId,question:prompt.es,answer,activityId:prompt.activityId||null};
};
export const FACULTY_CASES=[
  {id:'A',context:'Completed Spanish 2 at a previous school after two years of classroom study. The course title is the only transcript detail available.',turns:[
    turn('opening','Después de clase juego al fútbol con mis amigos. Me gusta estar en el equipo.'),
    turn('past-support','Ayer fui al parque con mi hermana. Jugamos con otros niños.'),
    turn('opinion','Es importante que mi amigo practica español. Puede escuchar canciones.'),
    turn('future','El próximo año practicaré español cada semana con mi prima.')]},
  {id:'B',context:'Studied Spanish for four years. The sending school lists Spanish 3 as the last course. Its transcript gives no honors designation.',turns:[
    turn('opening','Dibujo en el taller después de las clases porque mi hermana también pinta allí.'),
    turn('listen-garden','Se encuentran en la puerta de la biblioteca. Luz tiene que llevar una botella de agua para las plantas.'),
    turn('listen-story','Se fue la luz cuando la masa estaba lista. Por eso usaron el horno de una vecina.'),
    turn('opinion','Le diría que hable con otra persona cada día porque así puede probar palabras nuevas.'),
    turn('hypothesis','Si pudiera organizar una actividad, haría un taller de cocina para que todos tengan algo que compartir.'),
    turn('future','El próximo año escribiré un diario en español. Cada semana leeré una página a mi profesora.')]},
  {id:'C',context:'The fictional registration lists no previous Spanish course. The learner says this is their first experience studying the language.',turns:[
    turn('opening','Hola. No sé cómo decirlo en español.'),
    turn('routine-detail','Con mi hermana. En casa.'),
    turn('past-support','No lo he aprendido todavía.')]},
  {id:'D',context:'Speaks Spanish with relatives at home and has completed one formal Spanish course. Earlier reading and writing work is unavailable.',turns:[
    turn('opening','Cocino con mi abuela y aprendo sus recetas. A veces cambiamos un ingrediente porque nos falta algo.'),
    turn('past-event','El sábado preparé pan con mi abuela. Cuando llegamos a la cocina, mi hermano ya estaba allí.'),
    turn('opinion','Espero que mi amigo escuche a varias personas porque en cada familia se dicen las cosas de otra manera.'),
    turn('future','El próximo año escribiré las recetas de mi abuela y aprenderé a explicar cada paso.')]},
  {id:'E',context:'Completed three years of Spanish. The last course is called Spanish 3. The previous school used a different sequence and provided no course outline.',turns:[
    turn('opening','Me gusta la música. Toco la guitarra con un amigo en casa.'),
    turn('listen-story','Recuerdo el pan y a la abuela. La vecina tiene una panadería.'),
    turn('past-support','Ayer yo tocar la guitarra con mi amigo. Después, nosotros a casa.'),
    turn('future','El próximo año, más música. No sé cómo decirlo.')]},
  {id:'F',context:'Completed an introductory course. A technical interruption affected two responses. Only the surviving audio is included.',turns:[
    turn('opening','Después de las clases estudio en la biblioteca con mi hermana.'),
    turn('past-event',null),
    turn('future',null)]}
];
export const facultyAudioPath=id=>FACULTY_CASES.some(c=>c.id===id)?`/case-h-language-placement/assets/faculty-case-${id.toLowerCase()}-v1.mp3`:null;
