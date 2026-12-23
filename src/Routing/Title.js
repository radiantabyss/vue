//an action whose settings.title is a function sets the tab title itself once it mounts, and again
//as its data changes, so the title can show what the page loaded. the watcher stops with the
//action. the router can't do it: on first load the route resolves before the app mounts
export default async (app) => {
    app.mixin({
        mounted() {
            let settings = this.$options.settings;
            if ( !settings || typeof settings.title != 'function' ) {
                return;
            }

            this.$watch(
                () => ({ ...this.$data }),
                async () => {
                    document.title = await settings.title.call(this);
                },
                { deep: true, immediate: true }
            );
        },
    });
}
