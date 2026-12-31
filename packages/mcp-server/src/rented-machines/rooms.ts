/**
 * What rented machines use of HoloMesh: who is asking, what their role in the
 * room allows, and the machines the room last reported. Nothing else in this
 * folder reaches HoloMesh, and HoloMesh does not know this folder exists.
 */
export {
  hasBearerCapability,
  hasTeamPermission,
  json,
  parseJsonBody,
  reloadTeam,
  requireTeamAccessFresh,
  resolveToolCaller,
  teamStore,
  type HoloMeshBearerCapability,
  type RegisteredAgent,
  type TeamFleetSnapshotRecord,
} from '../holomesh-door';
