import { defaultMarkingScheme } from './marking-scheme';

const LEGACY = 'https://cms.peerlearning.com/tests/123';
const NEW_CMS = 'https://new-cms.avantifellows.org/test?id=504';

describe('defaultMarkingScheme', () => {
  it('leaves new-CMS tests blank: their marks live on each question', () => {
    expect(defaultMarkingScheme({ testType: 'assessment', course: 'CLAT', cmsUrl: NEW_CMS })).toBe(
      ''
    );
    expect(
      defaultMarkingScheme({
        testType: 'assessment',
        course: 'JEE Advanced',
        cmsUrl: 'https://staging-new-cms.avantifellows.org/test?id=8',
      })
    ).toBe('');
  });

  it('gives legacy CLAT and CA Foundation tests +1/-0.25', () => {
    expect(defaultMarkingScheme({ testType: 'assessment', course: 'CLAT', cmsUrl: LEGACY })).toBe(
      '1,-0.25'
    );
    expect(
      defaultMarkingScheme({ testType: 'assessment', course: 'CA Foundation', cmsUrl: LEGACY })
    ).toBe('1,-0.25');
  });

  it('goes by course, not stream: CUET Humanities uses stream "clat" and is +5/-1', () => {
    expect(
      defaultMarkingScheme({
        testType: 'assessment',
        course: 'CUET',
        stream: 'clat',
        cmsUrl: LEGACY,
      })
    ).toBe('4,-1');
  });

  it('keeps the existing defaults for everything else', () => {
    expect(defaultMarkingScheme({ testType: 'assessment', course: 'NEET', cmsUrl: LEGACY })).toBe(
      '4,-1'
    );
    expect(defaultMarkingScheme({ testType: 'homework', course: 'CLAT' })).toBe('1, 0');
    expect(defaultMarkingScheme({ testType: 'form', course: 'NEET' })).toBe('1, 0');
    expect(defaultMarkingScheme({ testType: 'assessment', cmsUrl: 'not a url' })).toBe('4,-1');
  });
});
