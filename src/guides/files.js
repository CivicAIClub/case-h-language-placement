// The files the local server may send for the guides (see server.mjs).
import {CLIP_IDS, GUIDES, ownVoiceUrl} from './voices.js';

export const GUIDE_PAGE_FILES = Object.freeze([
  '/guides.html', '/guides.css',
  ...['art-parts','files','guide','luna','mouth','rio','showcase','sol','states','ticker','timing','visemes','voice-manifest','voices']
    .map(name => `/src/guides/${name}.js`)
]);

export const guideVoicePaths = () => GUIDES.flatMap(guide => CLIP_IDS.map(clipId => ownVoiceUrl(guide.id, clipId)));
