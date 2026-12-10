export default {
    sourceDir: 'dist/extension',
    artifactsDir: 'dist/artifacts',
    run: {
        startUrl: ['https://meet.google.com'],
    },
    lint: {
        // Unlisted add-ons are self-hosted, so update_url is allowed.
        selfHosted: true,
    },
    sign: {
        channel: 'unlisted',
    },
};
