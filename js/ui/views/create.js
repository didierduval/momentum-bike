// The Create tab (#/create, 3.5; ARCHITECTURE §10 D51, UX §7.64): what you make or change — + New and ⋯ in its head,
// plans and challenges, sessions, workouts by kind and exercises, and Create's page of each kind (`?section=`). It is
// the Train view (./workouts.js) in its "make" mode, so both keep one set of rows, sheets and rules.

import { viewModule } from './workouts.js';

/** View module (CONTRACT_CHANGES §8.6). */
export default viewModule('make');
