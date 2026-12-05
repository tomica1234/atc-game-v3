export {
  type WorldPosition,
  type WorldVelocity,
  position,
  ORIGIN,
  distance,
  distanceSquared,
  add,
  subtract,
  scale,
  magnitude,
  velocityMagnitude,
  normalize,
  bearing,
  speedHeadingToVelocity,
  velocityToSpeedHeading,
  integratePosition,
  crossTrackDistance,
  projectOntoSegment,
  pointAlongSegment,
  rotate,
} from './vector2d';

export {
  DEFAULT_EPSILON,
  ALTITUDE_EPSILON_FT,
  nearlyEqual,
  altitudesEqual,
  clamp,
  inRange,
  roundTo,
} from './epsilon';

export { lerp, lerpPosition, lerpAngle, smoothstep, computeRenderAlpha } from './interpolation';

export {
  type ScreenPosition,
  type CameraState,
  type ViewportSize,
  CoordinateTransformer,
  panCamera,
  zoomCamera,
  DEFAULT_CAMERA,
  ZOOM_AIRPORT_DETAIL,
  ZOOM_RADAR_VIEW,
  ZOOM_EN_ROUTE,
  ZOOM_MIN,
  ZOOM_MAX,
} from './coordinate-transform';
