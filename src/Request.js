let sprite_version = import.meta.env.VITE_SPRITE_VERSION;
let get_params_format = import.meta.env.VITE_GET_PARAMS_FORMAT || 'php';
let post_format = import.meta.env.VITE_POST_FORMAT || 'default';
let current = {};

//content type used for POST when the caller doesn't set one, picked by VITE_POST_FORMAT
const post_content_types = {
    default: 'application/x-www-form-urlencoded',
    form_data: 'multipart/form-data',
    json: 'application/json',
};

const formatErrors = function(response) {
    let errors = [];
    if ( response && response.errors ) {
        for ( let i in response.errors ) {
            if ( typeof response.errors[i] === 'object' ) {
                for (let j in response.errors[i]) {
                    errors.push(response.errors[i][j]);
                }
            }
            else {
                errors.push(response.errors[i]);
            }
        }
    }
    else if ( response.statusText ) {
        errors.push(response.statusText);
    }

    return errors;
};

const serializeToURLEncoded = (obj, prefix) => {
    const str = [];
    for ( let p in obj ) {
        if ( obj.hasOwnProperty(p) ) {
            const key = prefix ? `${prefix}[${p}]` : p;
            const value = obj[p];

            if ( typeof value === "object" ) {
                str.push(serializeToURLEncoded(value, key));
            }
            else {
                str.push(encodeURIComponent(key) + "=" + encodeURIComponent(value));
            }
        }
    }
    return str.join("&");
};

const appendFormData = (formData, key, value) => {
    if ( value instanceof Blob ) {
        formData.append(key, value);
    }
    else if ( Array.isArray(value) ) {
        value.forEach((v) => formData.append(`${key}[]`, v));
    }
    else if ( typeof value === 'object' && value !== null ) {
        for ( let subKey in value ) {
            appendFormData(formData, `${key}[${subKey}]`, value[subKey]);
        }
    }
    else {
        formData.append(key, value);
    }
};

const buildParams = (obj, prefix = '', params = new URLSearchParams()) => {
    Object.entries(obj).forEach(([key, value]) => {
        const full_key = prefix ? `${prefix}[${key}]` : key;

        if ( Array.isArray(value) ) {
            if ( value.length ) {
                value.forEach((v, i) => {
                    if (typeof v === 'object') {
                        buildParams(v, `${full_key}[${i}]`, params);
                    }
                    else {
                        params.append(`${full_key}[]`, v);
                    }
                });
            }
            else {
                params.append(full_key, value);
            }
        }
        else if ( typeof value === 'object' && value !== null ) {
            buildParams(value, full_key, params);
        }
        else {
            params.append(full_key, value);
        }
    });

    return params;
}

//recursively drop undefined values. nulls and empty arrays follow the `empty` mode:
//'drop' removes them, 'empty' sends them as an empty string (form bodies can't carry null or [],
//and `key=` lets the backend read it as null to clear a field), 'keep' leaves them as-is (json)
const cleanPayload = (value, empty) => {
    if ( value === null ) {
        if ( empty == 'keep' ) {
            return null;
        }

        return empty == 'empty' ? '' : undefined;
    }

    if ( Array.isArray(value) ) {
        const cleaned = value.map((v) => cleanPayload(v, empty)).filter((v) => v !== undefined);

        if ( !cleaned.length && empty != 'keep' ) {
            return empty == 'empty' ? '' : undefined;
        }

        return cleaned;
    }

    if ( typeof value === 'object' && !(value instanceof Blob) ) {
        const cleaned = {};
        for ( let key in value ) {
            const v = cleanPayload(value[key], empty);

            if ( v !== undefined ) {
                cleaned[key] = v;
            }
        }

        return cleaned;
    }

    return value;
};

const request = function(method, edge, payload = {}, display_errors = false, base_url = null, auth_token = null, headers = {}, upload_progress = null) {
    return new Promise((resolve, reject) => {
        if ( !base_url ) {
            base_url = import.meta.env.VITE_BACK_URL;
        }

        if ( !auth_token ) {
            auth_token = localStorage.getItem('jwt_token');
        }

        if ( method == 'POST' ) {
            Alert.hide();
        }

        headers = { ...headers };

        if ( method == 'POST' && !headers['Content-Type'] ) {
            headers['Content-Type'] = post_content_types[post_format] || post_content_types.default;
        }

        let _button;
        if ( payload._button !== undefined ) {
            _button = payload._button;
            delete payload._button;
        }

        let _replace_html = false;
        if ( payload._replace_html !== undefined ) {
            _replace_html = payload._replace_html;
            delete payload._replace_html;
        }

        let _event;
        if ( payload._event !== undefined ) {
            _event = payload._event;
            _event.preventDefault();

            if ( _button === undefined ) {
                _button = _event.target;
            }

            delete payload._event;
        }

        if ( _button !== undefined ) {
            if ( _button.disabled ) {
                return;
            }
            _button.disabled = true;
        }

        let _cancel;
        if ( payload._cancel !== undefined ) {
            _cancel = new AbortController();
            delete payload._cancel;

            if ( current[edge] ) {
                try {
                    current[edge].abort();
                }
                catch(e) {}
            }

            current[edge] = _cancel;
        }

        //drop undefined keys; nulls and empty arrays are dropped on GET, sent as empty values
        //in form bodies and kept as-is in json
        let empty = 'keep';
        if ( method == 'GET' ) {
            empty = 'drop';
        }
        else if ( ['multipart/form-data', 'application/x-www-form-urlencoded'].includes(headers['Content-Type']) ) {
            empty = 'empty';
        }

        payload = cleanPayload(payload, empty);

        let data;
        let url = base_url + edge;

        if ( method == 'GET' ) {
            if ( get_params_format == 'php' ) {
                url += '?' + buildParams(payload);
            }
            else {
                url += '?' + new URLSearchParams(payload).toString();
            }
        }
        else if ( method == 'POST' ) {
            if ( headers['Content-Type'] == 'multipart/form-data' ) {
                data = new FormData();

                for ( let key in payload ) {
                    appendFormData(data, key, payload[key]);
                }

                delete headers['Content-Type'];
            }
            else if ( headers['Content-Type'] == 'application/x-www-form-urlencoded' ) {
                data = serializeToURLEncoded(payload).replace(/\&+$/, '');
            }
            else {
                data = JSON.stringify(payload);
                headers['Content-Type'] = 'application/json';
            }
        }

        if ( auth_token ) {
            if ( typeof auth_token !== 'object' ) {
                auth_token = { jwt_token: auth_token };
            }
            for ( let key in auth_token ) {
                if ( auth_token[key] !== '' && auth_token[key] !== null ) {
                    url += url.includes('?') ? '&' : '?';
                    url += `${key}=${auth_token[key]}`;
                }
            }
        }

        let _button_html;
        if ( typeof _button !== 'undefined' ) {
            _button_html = _button.innerHTML;

            if ( _replace_html ) {
                _button.innerHTML = `<svg class="svg-request-spinner"><use xlink:href="/sprites.svg?v=${sprite_version}#request-spinner"></use></svg>`;
            }
            else {
                _button.innerHTML += `&nbsp;<svg class="svg-request-spinner"><use xlink:href="/sprites.svg?v=${sprite_version}#request-spinner"></use></svg>`;
            }
        }

        let options = { method, headers };

        if ( method != 'GET' ) {
            options.body = data;
        }

        if ( _cancel ) {
            options.signal = _cancel.signal;
        }

        fetch(url, options)
        .then(async (response) => {
            if ( _button !== undefined ) {
                _button.disabled = false;
                _button.innerHTML = _button_html;
            }

            delete current[edge];

            const response_data = await response.json();

            if ( edge.match(/\.json/) ) {
                return resolve(response_data);
            }

            if ( response.ok && response_data.success ) {
                return resolve(response_data.data);
            }

            const errors = formatErrors(response_data);
            if ( display_errors ) {
                Alert.error(errors.join('<br/>'), 7000);
            }

            reject(errors);
        })
        .catch((error) => {
            if ( error.name == 'AbortError' ) {
                return;
            }

            delete current[edge];

            let errors = [error.message];

            if ( display_errors ) {
                Alert.error(__('Internal Server Error. We\'re fixing the problem. Please retry in a couple of hours.'), 7000);
            }

            if ( _button !== undefined ) {
                _button.disabled = false;
                _button.innerHTML = _button_html;
            }

            reject(errors);
        });
    });
};

let self = {
    get(edge, payload = {}, display_errors = false, base_url = null, auth_token = null, headers = {}) {
        return request('GET', edge, payload, display_errors, base_url, auth_token, headers);
    },

    post(edge, payload = {}, display_errors = true, base_url = null, auth_token = null, headers = {}) {
        return request('POST', edge, payload, display_errors, base_url, auth_token, headers);
    },

    upload(edge, payload = {}, display_errors = true, upload_progress, base_url = null, auth_token = null, headers = {}) {
        headers['Content-Type'] = 'multipart/form-data';
        return request('POST', edge, payload, display_errors, base_url, auth_token, headers, upload_progress);
    },
};

export default self;
