// Images fetched by URL for re-upload. Uses the composer's guarded loader: http(s)
// only, size and time limits, and no access to private network addresses.
export { fetchImage } from '../media/remote.js';
