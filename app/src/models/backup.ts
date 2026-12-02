import { ProgramBlueprint } from '@/models/blueprint-models';
import {
  FeedIdentity,
  FollowedFeedUser,
  FollowerFeedUser,
  FollowRequestInboxMessage,
  PendingFeedUser,
  SessionUserEvent,
} from '@/models/feed-models';
import { Session } from '@/models/session-models';
import { ExerciseDescriptor } from '@/models/exercise-models';

export interface FeedBackupData {
  identity: FeedIdentity;
  feedItems: SessionUserEvent[];
  followers: FollowerFeedUser[];
  followed: (PendingFeedUser | FollowedFeedUser)[];
  followRequests: FollowRequestInboxMessage[];
}

export interface BackupData {
  workouts: Session[];
  programs: Record<string, ProgramBlueprint>;
  activeProgramId?: string;
  exercises?: Record<string, ExerciseDescriptor>;
  feed?: FeedBackupData;
}
