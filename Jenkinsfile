pipeline {
    agent any

    environment {
        PRODUCTION_DIR = "/home/swepi/Desktop/trinidad-news-comparer"
    }

    stages {
        stage('Setup') {
            steps {
                sh 'docker run --rm -v "$PWD:/app" -w /app node:22-alpine npm ci'
            }
        }

        // A failure in either stage stops the pipeline before Deploy.
        stage('Type check') {
            steps {
                sh 'docker run --rm -v "$PWD:/app" -w /app node:22-alpine npm run lint'
            }
        }

        stage('Test') {
            steps {
                sh 'docker run --rm -v "$PWD:/app" -w /app node:22-alpine npm test'
            }
        }

        stage('Deploy') {
            steps {
                sh """
                    sudo rsync -av --delete --chown=swepi:swepi \
                        --exclude='.env' \
                        --exclude='node_modules/' \
                        --exclude='.git/' \
                        ./ ${PRODUCTION_DIR}/
                    cd ${PRODUCTION_DIR} && docker compose up -d --build
                """
            }
        }
    }

    post {
        failure {
            echo "Pipeline failed. Check the logs for details."
        }
    }
}
