import {COURSES} from './criteria.js';
import {FACULTY_CASES,PACKET_VERSION,facultyAudioPath} from './faculty-cases.js';
import {facultyRecognition,facultyEdition} from './faculty-recognition.js';
import {listeningActivity} from './listening.js';
import {compareSpokenTurns,featureLabel} from './spoken-evidence.js';

export function makeFacultyPacket(){
  return {version:PACKET_VERSION+'-'+facultyEdition.slice(0,16),courses:COURSES,cases:FACULTY_CASES.map(item=>{
    const turns=item.turns.map((turn,i)=>({...turn,kind:'recorded',speech:facultyRecognition[item.id][i],
      listeningSupport:turn.activityId?{completions:1,transcriptShown:false,audioIssue:false}:null}));
    const comparison=compareSpokenTurns(turns);
    return {id:item.id,context:item.context,audio:facultyAudioPath(item.id),
      turns:turns.map(t=>({question:t.question,answer:t.answer,passage:listeningActivity(t.activityId)?.lines||[]})),
      comparison:{course:comparison.course,missing:comparison.missing,evidence:comparison.evidence.map(e=>({turn:e.turn,quote:e.quote,labels:e.features.map(featureLabel)}))}};
  })};
}
