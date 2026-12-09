const frontendOrigin = (process.env.FRONTEND_URL || '').replace(/\/+$/, '');

const ABOUT_MEDIA = {
  team: [
    {
      key: 'team-1',
      publicId: 'legacy/about/team/team-1',
      sourceUrl: `${frontendOrigin}/images/team/team-1.jpg`,
    },
    {
      key: 'team-2',
      publicId: 'legacy/about/team/team-2',
      sourceUrl: `${frontendOrigin}/images/team/team-2.jpg`,
    },
    {
      key: 'team-3',
      publicId: 'legacy/about/team/team-3',
      sourceUrl: `${frontendOrigin}/images/team/team-3.jpg`,
    },
    {
      key: 'team-4',
      publicId: 'legacy/about/team/team-4',
      sourceUrl: `${frontendOrigin}/images/team/team-4.jpg`,
    },
  ],
  reviewers: [
    { key: 'reviewer-1', name: 'Reviewer One', publicId: 'legacy/about/reviewers/reviewer-1' },
    { key: 'reviewer-2', name: 'Reviewer Two', publicId: 'legacy/about/reviewers/reviewer-2' },
    { key: 'reviewer-3', name: 'Reviewer Three', publicId: 'legacy/about/reviewers/reviewer-3' },
    { key: 'reviewer-4', name: 'Reviewer Four', publicId: 'legacy/about/reviewers/reviewer-4' },
    { key: 'reviewer-5', name: 'Reviewer Five', publicId: 'legacy/about/reviewers/reviewer-5' },
    { key: 'reviewer-6', name: 'Reviewer Six', publicId: 'legacy/about/reviewers/reviewer-6' },
    { key: 'reviewer-7', name: 'Reviewer Seven', publicId: 'legacy/about/reviewers/reviewer-7' },
    { key: 'reviewer-8', name: 'Reviewer Eight', publicId: 'legacy/about/reviewers/reviewer-8' },
  ],
  hero: { publicId: 'legacy/about/hero/about-hero' },
  loading: { publicId: 'legacy/ui/loading' },
  audio: { publicId: 'legacy/about/audio/about-music' },
};

module.exports = { ABOUT_MEDIA };
