"""Step 1. Download the open map data around Puducherry (Overture Maps, built from OpenStreetMap).
pip install pyarrow shapely; python3 fetch.py <work folder> [release]
"""
import os, sys, urllib.parse
import pyarrow.compute as pc, pyarrow.dataset as ds, pyarrow.fs as fs, pyarrow.parquet as pq

out = sys.argv[1]
release = sys.argv[2] if len(sys.argv) > 2 else '2026-12-16.0'
W, S, E, N = 79.735, 11.865, 79.870, 12.030
opts = {'anonymous': True, 'region': 'us-west-2'}
if os.environ.get('HTTPS_PROXY'):
    u = urllib.parse.urlparse(os.environ['HTTPS_PROXY'])
    opts['proxy_options'] = {k: v for k, v in dict(scheme='http', host=u.hostname, port=u.port, username=u.username, password=u.password).items() if v}
if os.environ.get('SSL_CERT_FILE'):
    opts['tls_ca_file_path'] = os.environ['SSL_CERT_FILE']
s3 = fs.S3FileSystem(**opts)
box = (pc.field('bbox', 'xmin') < E) & (pc.field('bbox', 'xmax') > W) & (pc.field('bbox', 'ymin') < N) & (pc.field('bbox', 'ymax') > S)
for theme in ['transportation/type=segment', 'base/type=water', 'base/type=land_use', 'base/type=land', 'base/type=infrastructure', 'divisions/type=division']:
    d = ds.dataset(f'overturemaps-us-west-2/release/{release}/theme={theme}/', filesystem=s3, format='parquet')
    cols = [c for c in ['geometry', 'names', 'subtype', 'class', 'sources'] if c in d.schema.names]
    t = d.to_table(columns=cols, filter=box)
    pq.write_table(t, os.path.join(out, theme.split('=')[-1] + '.parquet'))
    print(theme, t.num_rows)
