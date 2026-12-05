import { nextTick, watch } from 'vue';
import { createRouter, createWebHistory, createWebHashHistory, createMemoryHistory } from 'vue-router';
import Str from '@radiantabyss/support/src/Str.js';
import Actions from './Actions.js';
import Middleware from './Middleware.js';
import RouteFiles from './RouteFiles.js';
import Route from './Route.js';
import RouteCrud from './RouteCrud.js';

window.RouteFiles = RouteFiles;
window.Route = Route;
window.RouteCrud = RouteCrud;

//load route files
let context = import.meta.glob('/app/Routes/**/*.js');

const loadModules = async () => {
    window.Actions = await Actions();
    const files = Object.keys(context);

    for ( let i = 0; i < files.length; i++ ) {
        let file = files[i].replace('/app/Routes/', '').replace(/\.js$/, '');
        window.__route_file = file;

        if ( !RouteFiles[__route_file] ) {
            RouteFiles[__route_file] = [];
        }

        await context[files[i]]();
    }
}

export default async (history_mode = 'web') => {
    let runMiddleware = await Middleware();

    await loadModules();

    let history;
    if ( history_mode == 'web' ) {
        history = createWebHistory();
    }
    else if ( history_mode == 'hash' ) {
        history = createWebHashHistory();
    }
    else if ( history_mode == 'memory' ) {
        history = createMemoryHistory();
    }

    //create router
    const Router = createRouter({
        history,
        routes: [],
        duplicateNavigationPolicy: 'reload',
        scrollBehavior(to, from, scroll) {
            if ( (to.meta.settings && to.meta.settings.disable_scroll)
                || (from.name == to.name && (!to.meta.settings || !to.meta.settings.force_scroll)) ) {
                return scroll;
            }

            return {
                top: 0,
                left: 0,
            };
        },
    });

    //run middleware
    Router.beforeEach(async (to, from, next) => {
        try {
            await runMiddleware(to, from);
            next();
        }
        catch(redirect) {
            if ( redirect === false || to.path == redirect ) {
                return next();
            }

            next({path: redirect});
        }
    });

    Router.afterEach((to, from) => {
        //save previous route
        localStorage.setItem('_previous_route', from.fullPath != '/' ? from.fullPath : '');

        //change document title
        let title = to.name.replace(/\//g, ' / ').replace(/Action$/, '');
        if ( to.meta.settings.title ) {
            if ( typeof to.meta.settings.title == 'function' ) {
                nextTick(async () => {
                    let record = to.matched[to.matched.length - 1];
                    if ( !record || !record.instances ) {
                        return;
                    }

                    let instance = record.instances.default;
                    if ( !instance ) {
                        return;
                    }

                    watch(
                        () => ({ ...instance.$data }),
                        async () => {
                            document.title = await to.meta.settings.title.call(instance);
                        },
                        { deep: true }
                    );
                });
            }
            else {
                document.title = to.meta.settings.title;
            }
        }
        else {
            document.title = `${title} :: ${import.meta.env.VITE_NAME}`;
        }
    });

    return { Router, RouteFiles };
};
