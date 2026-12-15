export type Stage = "production" | "preview";

export type Viewer = {
  sub: string;
  name: string;
  stage: Stage;
};

export type StoryCard = {
  id: string;
  title: string;
  authorName: string;
  createdAt: string;
  own: boolean;
  unlocked: boolean;
  body: string | null;
};

export type HomeData = {
  balance: number;
  checkedInToday: boolean;
  checkedInOn: string | null;
  stories: StoryCard[];
};
