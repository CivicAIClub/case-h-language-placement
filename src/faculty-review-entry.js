import {makeFacultyPacket} from './faculty-packet.js';
import {mountFacultyReview} from './faculty-review.js';
mountFacultyReview(document.querySelector('#packet'),makeFacultyPacket());
