/** Lets page ingest open the one web page a caller named. Importing this file connects it. */
import { connectOnlineParts } from '../engine/online-port';

connectOnlineParts({ fetchPage: (input, init) => fetch(input, init) });
